import { spawn, type SpawnOptions } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect } from "@jest/globals";
import { classifyDocument } from "./graphqlDocument.mjs";
import { SECRET_STRINGS, seedSession } from "./secrets.js";

const repoRoot = process.cwd();
const distDir = path.join(repoRoot, "dist");
const cliEntry = path.join(distDir, "index.js");
const preload = path.join(repoRoot, "tests", "support", "networkMock.mjs");
const seeder = path.join(repoRoot, "tests", "support", "seedSession.mjs");
const reader = path.join(repoRoot, "tests", "support", "readSession.mjs");

const TIMEOUT_MS = 60_000;

export interface LoggedRequest {
  kind: "auth" | "read" | "write" | "unmocked" | "violation";
  method?: string;
  host?: string;
  path?: string;
  body?: string;
  what?: string;
}

export interface CliRun {
  code: number | null;
  stdout: string;
  stderr: string;
  requests: LoggedRequest[];
}

export interface Sandbox {
  dir: string;
  configDir: string;
  sessionFile: string;
  keyFile: string;
  // Spawns the built CLI (`node dist/index.js ...args`) with the mocked network preload.
  // `stdin`, when given, is written to the child's standard input; otherwise stdin is closed.
  run(
    args: string[],
    extraEnv?: Record<string, string | undefined>,
    stdin?: string,
  ): Promise<CliRun>;
  // Runs an ES module script (`node --input-type=module -e script`) under the same mocked network
  // preload and request log as `run`, for tests of the mock itself and of the checks below.
  runNode(script: string): Promise<CliRun>;
  // Like run, but the parent closes its read end of stdout before the CLI writes, as
  // `alexactl ... | head -1` does once head is done. Resolves with the exit code and stderr.
  runWithClosedStdout(args: string[]): Promise<{ code: number | null; stderr: string }>;
  // Asserts the run never tripped the network guard, hit an unmocked path, or printed a secret.
  expectClean(run: CliRun): void;
  // Asserts the run sent nothing that could change an account: only GETs, the alexa-cookie2 token
  // refresh, and GraphQL POSTs whose parsed operations are all queries (the read routes use POST
  // for GraphQL). A mutation, a subscription or an unparseable document fails.
  expectReadOnly(run: CliRun): void;
  // Decrypts session.enc through the built FileSecretStore and returns the stored session.
  readSession(): Promise<Record<string, unknown>>;
}

function childEnv(sandboxDir: string, extra: Record<string, string | undefined>) {
  const env: Record<string, string | undefined> = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.toUpperCase().startsWith("ALEXACTL_") && name !== "NODE_OPTIONS") env[name] = value;
  }
  // Keep the real home (and any real alexactl config) out of reach.
  env["HOME"] = sandboxDir;
  env["USERPROFILE"] = sandboxDir;
  env["LOCALAPPDATA"] = path.join(sandboxDir, "localappdata");
  env["NODE_OPTIONS"] = `--import=${pathToFileURL(preload).href}`;
  // Keep a real /etc/alexactl/config.json out of the tests too.
  env["ALEXACTL_SYSTEM_CONFIG"] = path.join(sandboxDir, "no-system-config.json");
  env["ALEXACTL_SECRET_BACKEND"] = "file";
  env["ALEXACTL_MIN_REQUEST_INTERVAL_MS"] = "100";
  return { ...env, ...extra };
}

function exec(
  file: string,
  args: string[],
  options: SpawnOptions,
  stdin?: string,
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    // No shell: argv array only, so quoting is identical on every OS.
    const child = spawn(file, args, {
      ...options,
      stdio: [stdin === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });
    if (stdin !== undefined) child.stdin?.end(stdin);
    let stdout = "";
    let stderr = "";
    child.stdout?.setEncoding("utf8").on("data", (c: string) => (stdout += c));
    child.stderr?.setEncoding("utf8").on("data", (c: string) => (stderr += c));
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`CLI timed out after ${TIMEOUT_MS} ms: ${args.join(" ")}\n${stderr}`));
    }, TIMEOUT_MS);
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout, stderr });
    });
  });
}

function readLog(file: string): LoggedRequest[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8")
    .split("\n")
    .filter((line) => line.trim() !== "")
    .map((line) => JSON.parse(line) as LoggedRequest);
}

export interface SandboxOptions {
  // Create a key with `session keygen --out` and store a fake session. Default true.
  seed?: boolean;
  // Create the key file but store no session.
  keyOnly?: boolean;
  // Replaces the seeded session (default: seedSession()).
  session?: Record<string, unknown>;
}

function requireBuild(): void {
  if (!existsSync(cliEntry)) {
    throw new Error(`${cliEntry} does not exist; run "npm run build" before the end to end tests`);
  }
}

// Runs `body` with a fresh sandbox (temp dir, key file, optionally a seeded session) and always
// removes it afterwards.
export async function withSandbox(
  options: SandboxOptions,
  body: (sandbox: Sandbox) => Promise<void>,
): Promise<void> {
  requireBuild();
  const seed = options.seed ?? true;
  const dir = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), "alexactl-e2e-")));
  const configDir = path.join(dir, "config");
  const keyFile = path.join(dir, "keys", "session.key");
  let counter = 0;
  const secrets = [...SECRET_STRINGS];

  const sandbox: Sandbox = {
    dir,
    configDir,
    sessionFile: path.join(configDir, "session.enc"),
    keyFile,
    async run(args, extraEnv = {}, stdin) {
      const log = path.join(dir, `network-${++counter}.jsonl`);
      const env = childEnv(dir, {
        ALEXACTL_CONFIG_DIR: configDir,
        ALEXACTL_SESSION_KEY_FILE: keyFile,
        ALEXACTL_E2E_LOG: log,
        ...extraEnv,
      });
      const result = await exec(process.execPath, [cliEntry, ...args], { env, cwd: dir }, stdin);
      return { ...result, requests: readLog(log) };
    },
    async runNode(script) {
      const log = path.join(dir, `network-${++counter}.jsonl`);
      const env = childEnv(dir, { ALEXACTL_CONFIG_DIR: configDir, ALEXACTL_E2E_LOG: log });
      const result = await exec(process.execPath, ["--input-type=module", "-e", script], {
        env,
        cwd: dir,
      });
      return { ...result, requests: readLog(log) };
    },
    runWithClosedStdout(args) {
      const env = childEnv(dir, {
        ALEXACTL_CONFIG_DIR: configDir,
        ALEXACTL_SESSION_KEY_FILE: keyFile,
        ALEXACTL_E2E_LOG: path.join(dir, `network-${++counter}.jsonl`),
      });
      return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [cliEntry, ...args], {
          env,
          cwd: dir,
          stdio: ["ignore", "pipe", "pipe"],
        });
        let stderr = "";
        child.stderr?.setEncoding("utf8").on("data", (c: string) => (stderr += c));
        // The CLI needs far longer to start than this takes, so its first write meets a dead pipe.
        child.stdout?.destroy();
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          reject(new Error(`CLI timed out after ${TIMEOUT_MS} ms: ${args.join(" ")}\n${stderr}`));
        }, TIMEOUT_MS);
        child.on("error", (err) => {
          clearTimeout(timer);
          reject(err);
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          resolve({ code, stderr });
        });
      });
    },
    expectClean(run) {
      const bad = run.requests.filter((r) => r.kind === "violation" || r.kind === "unmocked");
      expect(bad).toEqual([]);
      expect(run.stderr).not.toContain("ALEXACTL_E2E_NETWORK_GUARD");
      for (const secret of secrets) {
        expect(run.stdout).not.toContain(secret);
        expect(run.stderr).not.toContain(secret);
      }
    },
    async readSession() {
      const read = await exec(process.execPath, [reader, distDir, configDir, keyFile], {
        env: childEnv(dir, {}),
        cwd: dir,
      });
      expect(read.code).toBe(0);
      return JSON.parse(read.stdout) as Record<string, unknown>;
    },
    expectReadOnly(run) {
      expect(run.requests.filter((r) => r.kind === "write")).toEqual([]);
      for (const r of run.requests) {
        if (r.kind === "auth" || r.method === "GET") continue;
        expect(r.method).toBe("POST");
        expect(r.path).toBe("/nexus/v1/graphql");
        expect(classifyDocument((JSON.parse(r.body ?? "{}") as { query?: unknown }).query)).toBe(
          "read",
        );
      }
    },
  };

  try {
    if (seed || options.keyOnly) {
      const keygen = await sandbox.run(["session", "keygen", "--out", keyFile]);
      expect(keygen.code).toBe(0);
      secrets.push(readFileSync(keyFile, "utf8").trim());
    }
    if (seed) {
      const seeded = await exec(
        process.execPath,
        [seeder, distDir, configDir, keyFile, JSON.stringify(options.session ?? seedSession())],
        { env: childEnv(dir, {}), cwd: dir },
      );
      expect(seeded.stderr).toBe("");
      expect(seeded.code).toBe(0);
    }
    await body(sandbox);
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
  }
}

// Parses stdout as JSON, failing with the text when it is not (a stray log line would break it).
export function parseJson<T = unknown>(stdout: string): T {
  try {
    return JSON.parse(stdout) as T;
  } catch (err) {
    throw new Error(`stdout is not JSON: ${(err as Error).message}\n${stdout}`, { cause: err });
  }
}
