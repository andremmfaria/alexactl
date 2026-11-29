import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { test } from "@jest/globals";

// Opt-in tests against a REAL Amazon account. They never run in CI and never write: this helper
// refuses any command outside the read-only allow list below and any --yes or --confirm flag.
// They use the real config dir and the real stored session of the user running them.

const cliEntry = path.join(process.cwd(), "dist", "index.js");

export const LIVE_ENABLED = process.env["ALEXACTL_LIVE"] === "1";

const READ_ONLY: ReadonlyArray<readonly string[]> = [
  ["doctor"],
  ["login", "check"],
  ["inventory"],
  ["groups", "list"],
  ["routines", "list"],
];

export interface LiveRun {
  code: number | null;
  stdout: string;
  stderr: string;
}

export function runLive(args: string[]): Promise<LiveRun> {
  const command = args.filter((a) => a !== "--json" && a !== "--online");
  const allowed = READ_ONLY.some((prefix) => prefix.every((word, i) => command[i] === word));
  const writes = args.some((a) =>
    ["--yes", "--confirm", "--dry-run", "export", "import"].includes(a),
  );
  if (!allowed || writes || command.length > 2) {
    throw new Error(`live tests are read only; refusing: alexactl ${args.join(" ")}`);
  }
  if (!existsSync(cliEntry)) throw new Error('dist/index.js is missing; run "npm run build" first');
  return new Promise((resolve, reject) => {
    // No shell and no network preload: this talks to the real Amazon, read only.
    const child = spawn(process.execPath, [cliEntry, ...args], {
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.setEncoding("utf8").on("data", (c: string) => (stdout += c));
    child.stderr.setEncoding("utf8").on("data", (c: string) => (stderr += c));
    child.on("error", reject);
    child.on("close", (code) => resolve({ code, stdout, stderr }));
  });
}

async function sessionPresent(): Promise<boolean> {
  if (!LIVE_ENABLED) return false;
  const run = await runLive(["login", "check", "--json"]);
  return run.code === 0 && /"present":\s*true/.test(run.stdout);
}

// Skipped (and reported as skipped) unless ALEXACTL_LIVE=1 and a real session is stored.
export const liveTest = (await sessionPresent()) ? test : test.skip;
