import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { librarySelfCheck } from "../../../gateway/client/selfCheck.js";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, jest, test } from "@jest/globals";
import { createHash } from "node:crypto";
import { FileSecretStore } from "../../../session/fileSecretStore.js";
import type { KeyProvider } from "../../../session/keyProvider.js";
import { createLazySessionStore } from "../../../session/lazySessionStore.js";
import { selectSessionStore } from "../../../session/selectStore.js";
import { createSessionStoreFrom } from "../../../session/sessionStore.js";
import { resolvePaths, type Paths } from "../../../utils/paths.js";
import { ConfigError } from "../../../utils/errors.js";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { createSessionStore } from "../../../session/sessionStore.js";
import { loadConfig } from "../../../utils/config.js";
import {
  AuthExpiredError,
  AmbiguousForbiddenError,
  ResponseShapeError,
} from "../../../utils/errors.js";
import { createRenderer } from "../../render.js";
import { nodeVersionOk, runDoctor, type DoctorContext } from "../doctor.js";

const render = createRenderer({ json: true, write: () => undefined });
const config = () => loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
const store = (value: string | null | Error) =>
  createSessionStore(
    "alexactl/session",
    {
      passShow: async () => {
        if (value instanceof Error) throw value;
        return value;
      },
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
const status = (r: Awaited<ReturnType<typeof runDoctor>>, name: string) =>
  r.checks.find((c) => c.name.startsWith(name))?.status;

async function ctx(over: Partial<DoctorContext> = {}): Promise<DoctorContext> {
  return {
    config: await config(),
    store: store(
      JSON.stringify({
        cookie: "SECRET",
        capturedAt: "2026-11-01T00:00:00.000Z",
        region: "amazon.co.uk",
      }),
    ),
    render,
    online: false,
    nodeVersion: "24.1.0",
    now: () => new Date("2026-11-29T00:00:00.000Z"),
    ...over,
  };
}

test("nodeVersionOk compares against the engines minimum", () => {
  expect(nodeVersionOk("22.18.0")).toBe(true);
  expect(nodeVersionOk("v24.22.0")).toBe(true);
  expect(nodeVersionOk("22.17.9")).toBe(false);
  expect(nodeVersionOk("20.0.0")).toBe(false);
});

test("a healthy offline run passes, reports age and skips the online probes", async () => {
  const report = await runDoctor(await ctx());
  expect(report.ok).toBe(true);
  expect(report.online).toBe(false);
  expect(status(report, "config")).toBe("ok");
  expect(status(report, "session present")).toBe("ok");
  expect(report.checks.find((c) => c.name === "session age")!.detail).toMatch(/28 day/);
  expect(status(report, "session region")).toBe("ok");
  expect(report.checks.filter((c) => c.name.startsWith("online")).map((c) => c.status)).toEqual([
    "skipped",
    "skipped",
    "skipped",
  ]);
  expect(JSON.stringify(report)).not.toContain("SECRET");
});

test("the library check is skipped offline and reports version, count and verdict with --online", async () => {
  const offline = await runDoctor(await ctx());
  expect(offline.checks.find((c) => c.name === "library")).toMatchObject({ status: "skipped" });

  const dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-doctor-lib-"));
  try {
    const paths = resolvePaths({ env: { ALEXACTL_CONFIG_DIR: dir } });
    const gateway = createFakeGateway();
    const report = await runDoctor(await ctx({ online: true, gateway, paths }));
    const check = report.checks.find((c) => c.name === "library")!;
    const info = librarySelfCheck();
    // A missing verdict file is not a failure.
    expect(check.status).toBe("ok");
    expect(check.detail).toBe(
      `spec ${info.specVersion}, ${info.operationCount} operations ` +
        `(${info.restOperations} REST, ${info.graphqlOperations} GraphQL), identity verdict: none recorded`,
    );
    expect(info.operationCount).toBeGreaterThan(0);

    writeFileSync(
      path.join(dir, "identity-verdicts.json"),
      JSON.stringify({
        verdicts: [
          { host: "alexa.amazon.co.uk", family: "smarthome", profile: "P1-ios-bridge", at: 1 },
        ],
      }),
    );
    const withVerdict = await runDoctor(await ctx({ online: true, gateway, paths }));
    expect(withVerdict.checks.find((c) => c.name === "library")!.detail).toContain(
      "identity verdict: alexa.amazon.co.uk smarthome: P1-ios-bridge",
    );

    writeFileSync(path.join(dir, "identity-verdicts.json"), "{broken");
    const broken = await runDoctor(await ctx({ online: true, gateway, paths }));
    expect(broken.checks.find((c) => c.name === "library")).toMatchObject({ status: "warn" });
    expect(broken.ok).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("doctor lists the experimental commands and operations as a warning, not a failure", async () => {
  const report = await runDoctor(await ctx());
  const check = report.checks.find((c) => c.name === "experimental commands")!;
  expect(check.status).toBe("warn");
  expect(check.detail).toContain("groups set-members");
  expect(check.detail).toContain("routines import");
  expect(check.detail).toContain("forgetEndpoint");
  expect(check.detail).toContain("deregisterDevice");
  expect(check.detail).toContain("devices delete");
  expect(report.ok).toBe(true);
});

test("offline mode never touches the gateway even if one is supplied", async () => {
  const gateway = createFakeGateway();
  await runDoctor(await ctx({ gateway }));
  expect(gateway.calls).toEqual([]);
});

test("a missing session, a region mismatch and a bad node version fail", async () => {
  expect((await runDoctor(await ctx({ store: store(null) }))).ok).toBe(false);
  const mismatch = await runDoctor(
    await ctx({ store: store(JSON.stringify({ region: "amazon.com", capturedAt: "x" })) }),
  );
  expect(status(mismatch, "session region")).toBe("fail");
  expect(status(await runDoctor(await ctx({ nodeVersion: "20.1.0" })), "node version")).toBe(
    "fail",
  );
});

test("a session without a region only warns, and a broken store fails", async () => {
  const noRegion = await runDoctor(
    await ctx({ store: store(JSON.stringify({ capturedAt: "x" })) }),
  );
  expect(status(noRegion, "session region")).toBe("warn");
  expect(noRegion.ok).toBe(true);
  const noPass = await runDoctor(
    await ctx({ store: store(new Error("Failed to run pass: ENOENT")) }),
  );
  expect(status(noPass, "session present")).toBe("fail");
});

test("an invalid config is reported without crashing", async () => {
  const report = await runDoctor(
    await ctx({ config: undefined, configError: "Invalid configuration: bogus", store: undefined }),
  );
  expect(report.checks[0]).toMatchObject({ name: "config", status: "fail" });
  expect(report.ok).toBe(false);
});

test("online probes read inventory, groups and routines only", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [
      { kind: "echo", id: "S1", name: "E", type: "ECHO", reachability: "online", groups: [] },
      {
        kind: "smarthome",
        id: "amzn1.alexa.endpoint.e1",
        name: "L",
        type: "LIGHT",
        reachability: "unknown",
        groups: [],
      },
    ],
    listGroups: () => [
      { id: "g", name: "G", memberIds: ["amzn1.alexa.endpoint.e1"], source: "graphql" },
    ],
    listRoutines: () => [],
  });
  const report = await runDoctor(await ctx({ online: true, gateway }));
  expect(gateway.calls.map(([op]) => op)).toEqual(["listDevices", "listGroups", "listRoutines"]);
  expect(report.checks.filter((c) => c.name.startsWith("online")).map((c) => c.status)).toEqual([
    "ok",
    "ok",
    "ok",
    "ok",
  ]);
  expect(status(report, "online: group integrity")).toBe("ok");
  expect(report.ok).toBe(true);
});

test("group integrity warns about dangling members without extra reads and does not fail the run", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [],
    listGroups: () => [
      { id: "g", name: "G", memberIds: ["amzn1.alexa.endpoint.gone"], source: "graphql" },
    ],
    listRoutines: () => [],
  });
  const report = await runDoctor(await ctx({ online: true, gateway }));
  expect(gateway.calls.map(([op]) => op)).toEqual(["listDevices", "listGroups", "listRoutines"]);
  expect(status(report, "online: group integrity")).toBe("warn");
  expect(report.checks.find((c) => c.name === "online: group integrity")!.detail).toContain(
    "1 dangling",
  );
  expect(report.ok).toBe(true);
});

test("schema drift, auth and ambiguous 403 are reported distinctly and fail the run", async () => {
  const gateway = createFakeGateway({
    listDevices: () => {
      throw new ResponseShapeError("getSmarthomeDevicesV2", "expected a flat list");
    },
    listGroups: () => {
      throw new AmbiguousForbiddenError("/nexus/v1/graphql", "HTTP 403");
    },
    listRoutines: () => {
      throw new AuthExpiredError();
    },
  });
  const report = await runDoctor(await ctx({ online: true, gateway }));
  expect(report.checks.filter((c) => c.name.startsWith("online")).map((c) => c.status)).toEqual([
    "drift",
    "rejected",
    "skipped",
    "auth",
  ]);
  expect(report.ok).toBe(false);
});

test("a group read that fell back to the legacy phoenix route is a warning", async () => {
  const gateway = createFakeGateway({
    listGroups: () => [{ id: "g", name: "G", memberIds: [], source: "phoenix-legacy" }],
  });
  const report = await runDoctor(await ctx({ online: true, gateway }));
  expect(status(report, "online: groups")).toBe("warn");
  expect(report.ok).toBe(true);
});

test("--online with a failed connection reports it instead of throwing", async () => {
  const report = await runDoctor(await ctx({ online: true, connectError: new AuthExpiredError() }));
  expect(status(report, "online: connect")).toBe("auth");
  expect(report.ok).toBe(false);
});
// Secret backend and key source checks.

const SENTINEL_KEY = Buffer.alloc(32, 0x5a);
const SENTINEL_KEY_B64 = SENTINEL_KEY.toString("base64");
const SENTINEL_SESSION = "SENTINEL-SESSION-COOKIE";
const kidOf = (key: Buffer) =>
  createHash("sha256").update(key).digest().subarray(0, 8).toString("hex");

let dir: string;
let paths: Paths;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-doctor-"));
  paths = resolvePaths({
    env: { ALEXACTL_CONFIG_DIR: dir },
    platform: process.platform,
    home: "/h",
  });
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));

const fixedKeys = (key: Buffer): KeyProvider => ({
  id: "env",
  probe: async () => ({ available: true, detail: "fake" }),
  getKey: async () => Buffer.from(key),
  getOrCreateKey: async () => Buffer.from(key),
});

async function seedFile(key: Buffer): Promise<void> {
  const secret = new FileSecretStore(paths.sessionFile, fixedKeys(key));
  await createSessionStoreFrom(secret, { compact: true }).save({
    cookie: SENTINEL_SESSION,
    region: "amazon.co.uk",
  });
}

async function fileCtx(env: NodeJS.ProcessEnv, over: Partial<DoctorContext> = {}) {
  const cfg = await config();
  const lazy = createLazySessionStore(() =>
    selectSessionStore(cfg, paths, {
      env,
      platform: "linux",
      passResponds: async () => false,
      makePass: () => ({
        id: "pass",
        location: "alexactl/session",
        probe: async () => ({ available: false, detail: "none" }),
        get: async () => null,
        set: async () => undefined,
      }),
    }),
  );
  return ctx({
    store: lazy,
    env,
    paths,
    platform: "linux",
    keyringHasKey: async () => false,
    ...over,
  });
}

const detail = (r: Awaited<ReturnType<typeof runDoctor>>, name: string) =>
  r.checks.find((c) => c.name === name)?.detail;

test("file backend with an env key reports backend, key source, platform and config dir", async () => {
  await seedFile(SENTINEL_KEY);
  const stderr = jest.spyOn(process.stderr, "write");
  const report = await runDoctor(await fileCtx({ ALEXACTL_SESSION_KEY: SENTINEL_KEY_B64 }));
  const written = stderr.mock.calls.map((c) => String(c[0])).join("");
  stderr.mockRestore();
  expect(report.ok).toBe(true);
  expect(detail(report, "secret backend")).toBe(`file, ${paths.sessionFile}`);
  expect(detail(report, "key source")).toBe("env (ALEXACTL_SESSION_KEY)");
  expect(status(report, "key source")).toBe("ok");
  expect(detail(report, "session present")).toBe(paths.sessionFile);
  expect(detail(report, "config dir")).toBe(dir);
  expect(detail(report, "platform")).toMatch(/^linux \w+, node /);
  const names = report.checks.map((c) => c.name);
  expect(names).not.toContain("pass available");
  expect(names).not.toContain("pass / session");
  const everything = JSON.stringify(report) + written;
  expect(everything).not.toContain(SENTINEL_KEY_B64);
  expect(everything).not.toContain(SENTINEL_SESSION);
  expect(everything).not.toContain(kidOf(SENTINEL_KEY));
});

test("a wrong key fails session present without leaking key, key id or session text", async () => {
  await seedFile(SENTINEL_KEY);
  const other = Buffer.alloc(32, 0x33);
  const report = await runDoctor(await fileCtx({ ALEXACTL_SESSION_KEY: other.toString("base64") }));
  expect(status(report, "session present")).toBe("fail");
  expect(report.ok).toBe(false);
  const everything = JSON.stringify(report);
  for (const secret of [
    other.toString("base64"),
    SENTINEL_KEY_B64,
    SENTINEL_SESSION,
    kidOf(SENTINEL_KEY),
    kidOf(other),
  ]) {
    expect(everything).not.toContain(secret);
  }
});

test("an env key shadowing a keyring key warns", async () => {
  await seedFile(SENTINEL_KEY);
  const report = await runDoctor(
    await fileCtx({ ALEXACTL_SESSION_KEY: SENTINEL_KEY_B64 }, { keyringHasKey: async () => true }),
  );
  expect(status(report, "key source")).toBe("warn");
  expect(detail(report, "key source")).toMatch(/env overrides keyring/);
  expect(report.ok).toBe(true);
});

test("a key file inside the config dir and readable by others warns twice", async () => {
  await seedFile(SENTINEL_KEY);
  const keyFile = path.join(dir, "key.txt");
  writeFileSync(keyFile, SENTINEL_KEY_B64);
  const report = await runDoctor(
    // The real temp dir has host-style separators, so the host platform picks the path flavour.
    await fileCtx(
      { ALEXACTL_SESSION_KEY_FILE: keyFile },
      { keyFileMode: () => 0o644, platform: process.platform },
    ),
  );
  expect(status(report, "key source")).toBe("warn");
  expect(detail(report, "key source")).toMatch(/inside the config dir/);
  // The mode check is skipped on win32, where POSIX mode bits do not exist.
  if (process.platform !== "win32") {
    expect(detail(report, "key source")).toMatch(/readable by group or others/);
  }
  expect(JSON.stringify(report)).not.toContain(SENTINEL_KEY_B64);
  expect(report.ok).toBe(true);
});

test("a failed key source fails with the option list", async () => {
  const lazy = createLazySessionStore(async () => ({
    store: createSessionStoreFrom(new FileSecretStore(paths.sessionFile, fixedKeys(SENTINEL_KEY))),
    info: {
      backend: "file",
      location: paths.sessionFile,
      reason: "r",
      keySource: "keyring",
      legacy: false,
      notes: [],
    },
  }));
  const report = await runDoctor(
    await ctx({
      store: lazy,
      env: {},
      paths,
      makeKeys: () => ({
        ...fixedKeys(SENTINEL_KEY),
        id: "keyring",
        probe: async () => ({
          available: false,
          detail: "keyring unavailable (secret service not reachable)",
        }),
      }),
    }),
  );
  expect(status(report, "key source")).toBe("fail");
  expect(detail(report, "key source")).toMatch(/session keygen --out <file>.*Secret Service/);
  expect(report.ok).toBe(false);
});

test("legacy pass is reported as ok with the migrate hint and no key source check", async () => {
  const lazy = createLazySessionStore(async () => ({
    store: store(JSON.stringify({ cookie: "x", capturedAt: "t", region: "amazon.co.uk" })),
    info: {
      backend: "pass",
      location: "alexactl/session",
      reason: "r",
      legacy: true,
      notes: [],
    },
  }));
  const report = await runDoctor(await ctx({ store: lazy }));
  expect(status(report, "secret backend")).toBe("ok");
  expect(detail(report, "secret backend")).toBe(
    'pass, entry alexactl/session (legacy, existing entry kept; run "alexactl session migrate" to use the encrypted file store)',
  );
  expect(detail(report, "session present")).toBe("pass entry alexactl/session");
  expect(report.checks.some((c) => c.name === "key source")).toBe(false);
  expect(report.ok).toBe(true);
});

test("a selection error becomes a failed secret backend check and never throws", async () => {
  const lazy = createLazySessionStore(async () => {
    throw new ConfigError("No place to keep the session is available. Pick one: ...");
  });
  const report = await runDoctor(await ctx({ store: lazy }));
  expect(report.checks.find((c) => c.name === "secret backend")).toMatchObject({
    status: "fail",
    detail: expect.stringMatching(/No place to keep the session/) as unknown as string,
  });
  expect(report.ok).toBe(false);
  expect(report.checks.some((c) => c.name === "session present")).toBe(false);
});

test("on win32 doctor notes that permissions are not enforced and warns outside the home dir", async () => {
  const inside = resolvePaths({ platform: "win32", env: {}, home: "C:\\Users\\u" });
  const ok = await runDoctor(
    await ctx({ platform: "win32", paths: inside, home: "C:\\Users\\u", arch: "x64" }),
  );
  expect(status(ok, "config dir")).toBe("ok");
  expect(detail(ok, "config dir")).toMatch(/not enforced on Windows/);
  expect(detail(ok, "platform")).toMatch(/^win32 x64/);
  const outsidePaths = resolvePaths({
    platform: "win32",
    env: { ALEXACTL_CONFIG_DIR: "D:\\tools\\alexactl" },
    home: "C:\\Users\\u",
  });
  const warn = await runDoctor(
    await ctx({ platform: "win32", paths: outsidePaths, home: "C:\\Users\\u" }),
  );
  expect(status(warn, "config dir")).toBe("warn");
  expect(detail(warn, "config dir")).toMatch(/outside your home directory/);
});

test("doctor warns when an existing session, snapshot dir or config dir is wider than 0600 or 0700", async () => {
  await seedFile(SENTINEL_KEY);
  const modes = new Map<string, number>([
    [paths.configDir, 0o755],
    [paths.snapshotsDir, 0o750],
    [paths.sessionFile, 0o644],
    [paths.auditFile, 0o600],
  ]);
  const report = await runDoctor(
    await fileCtx(
      { ALEXACTL_SESSION_KEY: SENTINEL_KEY_B64 },
      { pathMode: (t) => modes.get(t) ?? null },
    ),
  );
  expect(status(report, "permissions")).toBe("warn");
  const text = detail(report, "permissions") ?? "";
  expect(text).toContain(`${paths.configDir} is 755`);
  expect(text).toContain(`${paths.snapshotsDir} is 750`);
  expect(text).toContain(`${paths.sessionFile} is 644`);
  expect(text).toMatch(/chmod 700 on this directory/);
  expect(text).toMatch(/chmod 600 on this file/);
  expect(text).not.toContain(paths.auditFile);
  expect(report.ok).toBe(true);
});

test("doctor reports owner only permissions as ok and says nothing when no path exists", async () => {
  const tight = new Map<string, number>([
    [paths.configDir, 0o700],
    [paths.sessionFile, 0o600],
  ]);
  const ok = await runDoctor(
    await fileCtx(
      { ALEXACTL_SESSION_KEY: SENTINEL_KEY_B64 },
      { pathMode: (t) => tight.get(t) ?? null },
    ),
  );
  expect(status(ok, "permissions")).toBe("ok");
  const none = await runDoctor(
    await fileCtx({ ALEXACTL_SESSION_KEY: SENTINEL_KEY_B64 }, { pathMode: () => null }),
  );
  expect(none.checks.some((c) => c.name === "permissions")).toBe(false);
});

test("doctor skips the permission check on win32", async () => {
  const report = await runDoctor(
    await ctx({ platform: "win32", pathMode: () => 0o777, home: "C:\\Users\\u" }),
  );
  expect(report.checks.some((c) => c.name === "permissions")).toBe(false);
});

test("config files check names the system and user files without reading them", async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-doc-"));
  try {
    const system = path.join(dir, "system.json");
    writeFileSync(system, JSON.stringify({ secretBackend: "pass" }));
    const report = await runDoctor(
      await ctx({ env: { ALEXACTL_SYSTEM_CONFIG: system }, platform: "linux", paths }),
    );
    const found = report.checks.find((c) => c.name === "config files");
    expect(found?.status).toBe("ok");
    expect(found?.detail).toBe(`system ${system} (present); user ${paths.configFile} (absent)`);
    expect(JSON.stringify(report)).not.toContain("secretBackend");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("pass chosen by config is not called legacy", async () => {
  const lazy = createLazySessionStore(async () => ({
    store: store(JSON.stringify({ cookie: "x", capturedAt: "t", region: "amazon.co.uk" })),
    info: {
      backend: "pass",
      location: "alexactl/session",
      reason: "secretBackend is pass",
      legacy: false,
      notes: [],
    },
  }));
  const report = await runDoctor(await ctx({ store: lazy }));
  expect(report.checks.find((c) => c.name === "secret backend")?.detail).toBe(
    "pass, entry alexactl/session (secretBackend is pass)",
  );
});

test("a pass read that never answers is reported as a failed check", async () => {
  const hung = createSessionStore(
    "alexactl/session",
    {
      passShow: () => new Promise<string | null>(() => undefined),
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
  const report = await runDoctor(await ctx({ store: hung, loadTimeoutMs: 20 }));
  expect(status(report, "session present")).toBe("fail");
  expect(report.checks.find((c) => c.name === "session present")?.detail).toMatch(
    /did not answer within/,
  );
  expect(report.ok).toBe(false);
});
