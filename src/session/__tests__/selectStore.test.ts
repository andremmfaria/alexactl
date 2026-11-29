import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "@jest/globals";
import { RemoteLibAdapter } from "../../gateway/adapters/remoteLib.js";
import { loadConfig, type Config } from "../../utils/config.js";
import { AuthExpiredError, ConfigError } from "../../utils/errors.js";
import { createLogger } from "../../utils/logging.js";
import { resolvePaths, type Paths } from "../../utils/paths.js";
import { FileSecretStore } from "../fileSecretStore.js";
import type { KeyProvider } from "../keyProvider.js";
import { createLazySessionStore } from "../lazySessionStore.js";
import type { SecretStore } from "../secretStore.js";
import { selectSessionStore, type SelectDeps } from "../selectStore.js";
import { createSessionStoreFrom } from "../sessionStore.js";

const KEY = Buffer.alloc(32, 7);
const OTHER_KEY = Buffer.alloc(32, 9);

let dir: string;
let paths: Paths;

beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-select-"));
  paths = resolvePaths({
    env: { ALEXACTL_CONFIG_DIR: dir },
    platform: process.platform,
    home: "/h",
  });
});
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));

const config = (overrides: Record<string, unknown> = {}): Promise<Config> =>
  loadConfig({ env: {}, configFile: "/nonexistent/config.json", overrides });

interface FakeKeys extends KeyProvider {
  calls: string[];
}
function fakeKeys(
  opts: { key?: Buffer | null; available?: boolean; hang?: boolean } = {},
): FakeKeys {
  const key = opts.key === undefined ? KEY : opts.key;
  const keys: FakeKeys = {
    id: "keyring",
    calls: [],
    probe: async () => {
      keys.calls.push("probe");
      if (opts.hang) return new Promise<never>(() => undefined);
      return { available: opts.available ?? true, detail: "fake keyring detail" };
    },
    getKey: async () => {
      keys.calls.push("getKey");
      return key === null ? null : Buffer.from(key);
    },
    getOrCreateKey: async () => {
      keys.calls.push("getOrCreateKey");
      return Buffer.from(key ?? KEY);
    },
  };
  return keys;
}

function fakePass(entryPresent: boolean): SecretStore & { calls: string[] } {
  const pass = {
    id: "pass" as const,
    location: "alexactl/session",
    calls: [] as string[],
    probe: async () => {
      pass.calls.push("probe");
      return { available: entryPresent, detail: "fake pass" };
    },
    get: async () => null,
    set: async () => undefined,
  };
  return pass;
}

function deps(over: SelectDeps = {}): SelectDeps {
  return { env: {}, platform: "linux", probeTimeoutMs: 200, ...over };
}

async function seedSessionFile(key: Buffer): Promise<void> {
  const store = createSessionStoreFrom(new FileSecretStore(paths.sessionFile, fakeKeys({ key })), {
    compact: true,
  });
  await store.save({ cookie: "c", region: "amazon.co.uk" });
}

test("an existing session.enc selects the file store without probing pass", async () => {
  await seedSessionFile(KEY);
  const pass = fakePass(true);
  const keys = fakeKeys();
  const sel = await selectSessionStore(
    await config(),
    paths,
    deps({ makePass: () => pass, makeKeys: () => keys }),
  );
  expect(sel.info).toMatchObject({
    backend: "file",
    location: paths.sessionFile,
    keySource: "keyring",
    legacy: false,
  });
  expect(pass.calls).toEqual([]);
});

test("an existing pass entry without session.enc keeps pass (legacy)", async () => {
  const pass = fakePass(true);
  const keys = fakeKeys();
  const sel = await selectSessionStore(
    await config(),
    paths,
    deps({ makePass: () => pass, makeKeys: () => keys }),
  );
  expect(sel.info).toMatchObject({ backend: "pass", location: "alexactl/session", legacy: true });
  expect(keys.calls).toEqual([]);
});

test("an explicit passEntryName with pass available and no entry yet prefers pass", async () => {
  const sel = await selectSessionStore(
    await config(),
    paths,
    deps({
      env: { ALEXACTL_PASS_ENTRY_NAME: "mine/session" },
      makePass: () => fakePass(false),
      passResponds: async () => true,
      makeKeys: () => fakeKeys(),
    }),
  );
  expect(sel.info.backend).toBe("pass");
  expect(sel.info.reason).toMatch(/explicit/);
});

test("a new install with no pass and a usable key source selects the file store", async () => {
  const keys = fakeKeys();
  const sel = await selectSessionStore(
    await config(),
    paths,
    deps({
      makePass: () => fakePass(false),
      passResponds: async () => true,
      makeKeys: () => keys,
    }),
  );
  expect(sel.info).toMatchObject({ backend: "file", keySource: "keyring" });
  expect(keys.calls).toEqual(["probe"]);
});

test("nothing available gives the option list and the probe detail", async () => {
  const err = await selectSessionStore(
    await config(),
    paths,
    deps({
      makePass: () => fakePass(false),
      passResponds: async () => false,
      makeKeys: () => fakeKeys({ available: false }),
    }),
  ).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ConfigError);
  const message = (err as Error).message;
  expect(message).toMatch(/session keygen --out/);
  expect(message).toMatch(/ALEXACTL_SESSION_KEY_FILE/);
  expect(message).toMatch(/ALEXACTL_SESSION_KEY /);
  expect(message).toMatch(/D-Bus/);
  expect(message).toMatch(/fake keyring detail/);
});

test("explicit pass on win32 is an error", async () => {
  const err = await selectSessionStore(
    await config({ secretBackend: "pass" }),
    paths,
    deps({ platform: "win32" }),
  ).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ConfigError);
  expect((err as Error).message).toMatch(/not available on Windows/);
});

test("explicit file never falls back to an existing pass entry and never probes", async () => {
  const pass = fakePass(true);
  const keys = fakeKeys({ available: false });
  const sel = await selectSessionStore(
    await config({ secretBackend: "file" }),
    paths,
    deps({ makePass: () => pass, makeKeys: () => keys }),
  );
  expect(sel.info.backend).toBe("file");
  expect(pass.calls).toEqual([]);
  expect(keys.calls).toEqual([]);
});

test("explicit pass never falls back to the file store", async () => {
  await seedSessionFile(KEY);
  const sel = await selectSessionStore(
    await config({ secretBackend: "pass" }),
    paths,
    deps({ makePass: () => fakePass(false), makeKeys: () => fakeKeys() }),
  );
  expect(sel.info.backend).toBe("pass");
});

test("an undecryptable session.enc names the existing pass entry", async () => {
  await seedSessionFile(KEY);
  const sel = await selectSessionStore(
    await config(),
    paths,
    deps({ makePass: () => fakePass(true), makeKeys: () => fakeKeys({ key: OTHER_KEY }) }),
  );
  const err = await sel.store.load().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/legacy pass entry "alexactl\/session" still exists/);
});

test("a missing key with session.enc and a pass entry names the pass entry as a ConfigError", async () => {
  await seedSessionFile(KEY);
  const sel = await selectSessionStore(
    await config(),
    paths,
    deps({ makePass: () => fakePass(true), makeKeys: () => fakeKeys({ key: null }) }),
  );
  const err = await sel.store.load().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ConfigError);
  expect((err as Error).message).toMatch(/legacy pass entry/);
});

test("an undecryptable session.enc without a pass entry does not mention pass", async () => {
  await seedSessionFile(KEY);
  const sel = await selectSessionStore(
    await config(),
    paths,
    deps({ makePass: () => fakePass(false), makeKeys: () => fakeKeys({ key: OTHER_KEY }) }),
  );
  const err = await sel.store.load().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).not.toMatch(/pass entry/);
});

test("a key probe that never settles is abandoned and reported as unavailable", async () => {
  const started = Date.now();
  const err = await selectSessionStore(
    await config(),
    paths,
    deps({
      probeTimeoutMs: 30,
      makePass: () => fakePass(false),
      passResponds: async () => false,
      makeKeys: () => fakeKeys({ hang: true }),
    }),
  ).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ConfigError);
  expect((err as Error).message).toMatch(/did not answer within/);
  expect(Date.now() - started).toBeLessThan(2000);
});

test("two consumers of one lazy store run the selection once", async () => {
  let selections = 0;
  const lazy = createLazySessionStore(async () => {
    selections += 1;
    return selectSessionStore(
      await config(),
      paths,
      deps({ makePass: () => fakePass(true), makeKeys: () => fakeKeys() }),
    );
  });
  const [a, b, info] = await Promise.all([lazy.load(), lazy.load(), lazy.describe()]);
  expect(a).toBeNull();
  expect(b).toBeNull();
  expect(info.backend).toBe("pass");
  expect(selections).toBe(1);
});

test("a selection error is memoised and rejects every consumer", async () => {
  let selections = 0;
  const lazy = createLazySessionStore(async () => {
    selections += 1;
    throw new ConfigError("no backend");
  });
  await expect(lazy.describe()).rejects.toThrow(/no backend/);
  await expect(lazy.load()).rejects.toThrow(/no backend/);
  expect(selections).toBe(1);
});

function spyRemote() {
  const state: { listener?: (...a: unknown[]) => void } = {};
  class Spy {
    cookieData = { localCookie: "c2", refreshToken: "new", loginCookie: "lc" };
    init(_c: unknown, cb: (e?: unknown) => void) {
      cb();
    }
    on(_e: string, l: (...a: unknown[]) => void) {
      state.listener = l;
    }
  }
  return { Spy, state };
}

test("a dry run never reaches getOrCreateKey, a persisted refresh does", async () => {
  await seedSessionFile(KEY);
  const run = async (persistSession: boolean) => {
    const keys = fakeKeys();
    const lazy = createLazySessionStore(async () =>
      selectSessionStore(
        await config(),
        paths,
        deps({ makePass: () => fakePass(false), makeKeys: () => keys }),
      ),
    );
    const { Spy, state } = spyRemote();
    const adapter = await RemoteLibAdapter.connect(
      await config(),
      lazy,
      createLogger({ level: "silent" }),
      Spy as never,
      { persistSession },
    );
    state.listener!("c2", "s", { adp_token: "a", device_private_key: "k" });
    expect(await adapter.flushSessionSaves()).toEqual([]);
    return keys.calls;
  };
  expect(await run(false)).not.toContain("getOrCreateKey");
  expect(await run(true)).toContain("getOrCreateKey");
});
