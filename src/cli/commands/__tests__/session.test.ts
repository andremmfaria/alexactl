import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs";
import { promises as nodeFs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "@jest/globals";
import { FileSecretStore } from "../../../session/fileSecretStore.js";
import type { KeyProvider } from "../../../session/keyProvider.js";
import type { PassClient, PassRemover } from "../../../session/pass.js";
import type { AtomicFsDeps } from "../../../utils/atomicFs.js";
import { loadConfig, type Config } from "../../../utils/config.js";
import { parseKey } from "../../../session/keyProvider.js";
import { ConfigError, UsageError, VerificationFailedError } from "../../../utils/errors.js";
import { createLogger } from "../../../utils/logging.js";
import { resolvePaths, type Paths } from "../../../utils/paths.js";
import { buildProgram, type ProgramDeps } from "../../program.js";
import { createRenderer } from "../../render.js";
import { exportSession, keygen, migrateSession, type SessionCommandDeps } from "../session.js";

const KEY = Buffer.alloc(32, 7);
const SESSION = { cookie: "SENTINEL-COOKIE", region: "amazon.co.uk", refreshToken: "RT" };
const PRETTY = JSON.stringify(SESSION, null, 2);

let dir: string;
let paths: Paths;
let config: Config;
let out: string[];
let err: string[];

beforeEach(async () => {
  dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-session-"));
  paths = resolvePaths({
    env: { ALEXACTL_CONFIG_DIR: dir },
    platform: process.platform,
    home: "/h",
  });
  config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  out = [];
  err = [];
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));

interface Harness {
  deps: SessionCommandDeps;
  calls: string[];
}

function harness(
  over: { pass?: string | null; keyFail?: boolean; readKey?: () => Buffer } = {},
): Harness {
  const calls: string[] = [];
  const keys: KeyProvider = {
    id: "env",
    probe: async () => ({ available: true, detail: "fake" }),
    getKey: async () => {
      calls.push("getKey");
      return over.readKey ? over.readKey() : Buffer.from(KEY);
    },
    getOrCreateKey: async () => {
      calls.push("getOrCreateKey");
      if (over.keyFail) throw new ConfigError("keyring locked");
      return Buffer.from(KEY);
    },
  };
  const pass: PassClient = {
    passShow: async () => {
      calls.push("passShow");
      return over.pass === undefined ? PRETTY : over.pass;
    },
    passInsertMultiline: async () => {
      calls.push("passInsert");
    },
  };
  const remover: PassRemover = {
    passRemove: async (entry) => {
      calls.push(`passRemove ${entry}`);
    },
  };
  return { calls, deps: { pass, remover, makeKeys: () => keys, platform: "linux" } };
}

const ctx = () => ({
  config,
  paths,
  render: createRenderer({ json: true, write: (t) => void out.push(t) }),
  writeErr: (t: string) => void err.push(t),
});

const readBack = () =>
  new FileSecretStore(paths.sessionFile, harness().deps.makeKeys!()).get().then((v) => v);

test("a dry run writes nothing, creates no key and never reads pass", async () => {
  const h = harness();
  const result = await migrateSession(ctx(), {}, h.deps);
  expect(result.applied).toBe(false);
  expect(h.calls).toEqual([]);
  expect(existsSync(paths.sessionFile)).toBe(false);
  expect(JSON.parse(out.join(""))).toMatchObject({ applied: false });
});

test("--yes creates the key first, copies, verifies by parsed equality and keeps the pass entry", async () => {
  const h = harness();
  const result = await migrateSession(ctx(), { yes: true }, h.deps);
  expect(result).toMatchObject({ applied: true, removedSource: false });
  expect(h.calls.slice(0, 2)).toEqual(["getOrCreateKey", "passShow"]);
  expect(h.calls.some((c) => c.startsWith("passRemove"))).toBe(false);
  expect(JSON.parse((await readBack())!)).toEqual(SESSION);
  const notices = err.join("");
  expect(notices).toMatch(/copied pass entry alexactl\/session/);
  expect(notices + out.join("")).not.toContain("SENTINEL-COOKIE");
});

test("a key failure aborts before pass is read and before any write", async () => {
  const h = harness({ keyFail: true });
  await expect(migrateSession(ctx(), { yes: true }, h.deps)).rejects.toThrow(/keyring locked/);
  expect(h.calls).toEqual(["getOrCreateKey"]);
  expect(existsSync(paths.sessionFile)).toBe(false);
});

test("an existing session.enc is refused without --overwrite and replaced with it", async () => {
  const h = harness();
  await migrateSession(ctx(), { yes: true }, h.deps);
  const again = harness();
  await expect(migrateSession(ctx(), { yes: true }, again.deps)).rejects.toThrow(/--overwrite/);
  await expect(migrateSession(ctx(), {}, again.deps)).rejects.toThrow(/--overwrite/);
  expect(again.calls).toEqual([]);
  const result = await migrateSession(ctx(), { yes: true, overwrite: true }, again.deps);
  expect(result.applied).toBe(true);
});

test("a copy that does not match aborts before the pass entry is removed", async () => {
  const h = harness();
  // Swap the freshly written file for a valid one holding a different session.
  const impostor = new FileSecretStore(path.join(dir, "other.enc"), h.deps.makeKeys!());
  const atomic: AtomicFsDeps = {
    fs: {
      writeFile: nodeFs.writeFile,
      open: nodeFs.open,
      unlink: nodeFs.unlink,
      rename: async (from, to) => {
        await impostor.set(JSON.stringify({ cookie: "someone else" }));
        await nodeFs.unlink(from);
        await nodeFs.rename(path.join(dir, "other.enc"), to);
      },
    },
  };
  const err1 = await migrateSession(
    ctx(),
    { yes: true, removeSource: true, confirm: "alexactl/session" },
    { ...h.deps, atomic },
  ).catch((e: unknown) => e);
  expect(err1).toBeInstanceOf(VerificationFailedError);
  expect(h.calls.some((c) => c.startsWith("passRemove"))).toBe(false);
});

test("a copy that cannot be read back with the active key aborts before removal", async () => {
  let reads = 0;
  const h = harness({ readKey: () => Buffer.alloc(32, ++reads) });
  await expect(
    migrateSession(ctx(), { yes: true, removeSource: true, confirm: "alexactl/session" }, h.deps),
  ).rejects.toThrow();
  expect(h.calls.some((c) => c.startsWith("passRemove"))).toBe(false);
});

test("a missing pass entry is a clear error", async () => {
  const h = harness({ pass: null });
  await expect(migrateSession(ctx(), { yes: true }, h.deps)).rejects.toThrow(
    /no pass entry named "alexactl\/session"/,
  );
  expect(existsSync(paths.sessionFile)).toBe(false);
});

test("--remove-source without the exact --confirm is refused even with --yes, before anything runs", async () => {
  for (const confirm of [undefined, "wrong/entry"]) {
    const h = harness();
    const e = await migrateSession(ctx(), { yes: true, removeSource: true, confirm }, h.deps).catch(
      (x: unknown) => x,
    );
    expect(e).toBeInstanceOf(UsageError);
    expect(h.calls).toEqual([]);
  }
});

test("--remove-source with the right --confirm removes the entry only after the verified copy", async () => {
  const h = harness();
  await migrateSession(
    ctx(),
    { yes: true, removeSource: true, confirm: "alexactl/session" },
    h.deps,
  );
  expect(h.calls.at(-1)).toBe("passRemove alexactl/session");
  expect(existsSync(paths.sessionFile)).toBe(true);
  expect(err.join("")).toMatch(/removed pass entry/);
});

test("migrate on win32 is an error", async () => {
  const h = harness();
  await expect(
    migrateSession(ctx(), { yes: true }, { ...h.deps, platform: "win32" }),
  ).rejects.toThrow(/Windows/);
});

function programWith(sessionDeps: SessionCommandDeps) {
  const gateways: number[] = [];
  const deps: ProgramDeps = {
    loadConfig: (overrides) =>
      loadConfig({ env: {}, configFile: "/nonexistent/config.json", overrides }),
    createLogger: () => createLogger({ level: "silent" }),
    createSessionStore: () => {
      throw new Error("the session commands must not use the session store of the gateway");
    },
    createGateway: async () => {
      gateways.push(1);
      throw new Error("the session commands must not construct a gateway");
    },
    flushSession: async () => undefined,
    write: (t) => void out.push(t),
    writeErr: (t) => void err.push(t),
    setExitCode: () => undefined,
    paths,
    sessionDeps,
  };
  const program = buildProgram(deps);
  program.exitOverride();
  return { program, gateways };
}

test("session migrate through the program never constructs a gateway", async () => {
  const h = harness();
  const { program, gateways } = programWith(h.deps);
  await program.parseAsync(["node", "alexactl", "--json", "session", "migrate", "--yes"]);
  expect(gateways).toEqual([]);
  expect(existsSync(paths.sessionFile)).toBe(true);
  expect(JSON.parse(out.join(""))).toMatchObject({ applied: true });
});
const posixOnly = process.platform === "win32" ? test.skip : test;

test("keygen writes a 32 byte base64 key, prints only the path and the variable, never the key", () => {
  const keyFile = path.join(os.tmpdir(), `alexactl-keygen-${process.pid}-${Date.now()}.key`);
  try {
    const result = keygen(ctx(), keyFile);
    const text = readFileSync(keyFile, "utf8");
    expect(text.trim()).toHaveLength(44);
    expect(parseKey(text, "test")).toHaveLength(32);
    expect(result).toEqual({ created: true, path: keyFile, env: "ALEXACTL_SESSION_KEY_FILE" });
    const shown = out.join("") + err.join("");
    // The renderer prints JSON, which escapes the backslashes of a Windows path.
    expect(shown).toContain(JSON.stringify(keyFile).slice(1, -1));
    expect(shown).toContain("ALEXACTL_SESSION_KEY_FILE");
    expect(shown).not.toContain(text.trim());
  } finally {
    rmSync(keyFile, { force: true });
  }
});

test("keygen refuses to overwrite an existing file and leaves it untouched", () => {
  const keyFile = path.join(dir, "elsewhere", "key.txt");
  keygen(ctx(), keyFile);
  const first = readFileSync(keyFile, "utf8");
  expect(() => keygen(ctx(), keyFile)).toThrow(/already exists/);
  expect(readFileSync(keyFile, "utf8")).toBe(first);
});

test("two keygen runs produce different keys", () => {
  const a = path.join(dir, "elsewhere", "a.key");
  const b = path.join(dir, "elsewhere", "b.key");
  keygen(ctx(), a);
  keygen(ctx(), b);
  expect(readFileSync(a, "utf8")).not.toBe(readFileSync(b, "utf8"));
});

posixOnly("keygen creates the key file with mode 0600", () => {
  const keyFile = path.join(dir, "elsewhere", "m.key");
  keygen(ctx(), keyFile);
  expect(statSync(keyFile).mode & 0o777).toBe(0o600);
});

test("keygen warns on stderr when the key file is inside the config dir", () => {
  keygen(ctx(), path.join(dir, "inside.key"));
  expect(err.join("")).toMatch(/inside the config dir/);
});

test("session keygen through the program never constructs a gateway or a session store", async () => {
  const { program, gateways } = programWith({});
  const keyFile = path.join(dir, "elsewhere", "p.key");
  await program.parseAsync(["node", "alexactl", "--json", "session", "keygen", "--out", keyFile]);
  expect(gateways).toEqual([]);
  expect(existsSync(keyFile)).toBe(true);
  expect(JSON.parse(out.join(""))).toMatchObject({ created: true, path: keyFile });
  expect(out.join("") + err.join("")).not.toContain(readFileSync(keyFile, "utf8").trim());
});

test("session keygen declares --out as mandatory", () => {
  const { program } = programWith({});
  const keygenCmd = program.commands
    .find((c) => c.name() === "session")!
    .commands.find((c) => c.name() === "keygen")!;
  expect(keygenCmd.options.find((o) => o.long === "--out")?.mandatory).toBe(true);
});

const COMPLETE_SESSION = {
  localCookie: "session-id=1; csrf=2",
  refreshToken: "SECRET-RT",
  loginCookie: "frc=a",
  macDms: { device_private_key: "SECRET-KEY", adp_token: "SECRET-ADP" },
  region: "amazon.co.uk",
};

const exportCtx = (stored: unknown) => ({
  store: {
    load: async () => stored as never,
    save: async (data: never) => data,
  },
  render: createRenderer({ json: false, write: (t) => void out.push(t) }),
  write: (t: string) => void out.push(t),
  writeErr: (t: string) => void err.push(t),
});

test("session export without --yes prints no session", async () => {
  const result = await exportSession(exportCtx(COMPLETE_SESSION), {});
  expect(result.applied).toBe(false);
  expect(out.join("")).toMatch(/Dry run/);
  expect(out.join("") + err.join("")).not.toContain("SECRET");
});

test("session export --yes prints the session as one JSON line and warns on stderr", async () => {
  const result = await exportSession(exportCtx(COMPLETE_SESSION), { yes: true });
  expect(result.applied).toBe(true);
  expect(out.join("")).toBe(`${JSON.stringify(COMPLETE_SESSION)}\n`);
  expect(err.join("")).toMatch(/WARNING: .* credential/);
  expect(err.join("")).not.toContain("SECRET");
});

test("session export refuses an incomplete session and prints nothing", async () => {
  const bare = { ...COMPLETE_SESSION, macDms: undefined };
  await expect(exportSession(exportCtx(bare), { yes: true })).rejects.toThrow(/macDms/);
  expect(out).toEqual([]);
});

test("session export with no stored session fails and prints nothing", async () => {
  await expect(exportSession(exportCtx(null), { yes: true })).rejects.toThrow(/No session/);
  expect(out).toEqual([]);
});
