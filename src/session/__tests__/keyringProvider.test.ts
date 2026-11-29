import { createHash } from "node:crypto";
import { expect, test } from "@jest/globals";
import {
  chooseKeyProvider,
  keyringAccountFor,
  keyringProvider,
  type KeyringModule,
} from "../keyProvider.js";
import { ConfigError, KeyringError } from "../../utils/errors.js";

interface Seen {
  service: string;
  account: string;
  options: unknown;
}

interface FakeKeyring {
  mod: KeyringModule;
  store: Map<string, number[]>;
  seen: Seen[];
  sets: string[];
  behaviour: {
    getError?: Error;
    constructError?: Error;
    // Returns a different value than was written, to prove read back is used.
    readBackOverride?: number[];
    hang?: boolean;
  };
}

function fakeKeyring(): FakeKeyring {
  const f: FakeKeyring = { store: new Map(), seen: [], sets: [], behaviour: {}, mod: undefined! };
  f.mod = {
    AsyncEntry: class {
      constructor(
        private service: string,
        private account: string,
        options?: unknown,
      ) {
        if (f.behaviour.constructError) throw f.behaviour.constructError;
        f.seen.push({ service, account, options });
      }
      async getSecret() {
        if (f.behaviour.hang) return new Promise<never>(() => undefined);
        if (f.behaviour.getError) throw f.behaviour.getError;
        const mapKey = `${this.service}/${this.account}`;
        if (f.behaviour.readBackOverride && f.sets.length > 0 && f.store.has(mapKey)) {
          return f.behaviour.readBackOverride;
        }
        return f.store.get(mapKey) ?? null;
      }
      async setSecret(secret: Uint8Array) {
        if (f.behaviour.hang) return new Promise<never>(() => undefined);
        f.sets.push(this.account);
        f.store.set(`${this.service}/${this.account}`, Array.from(secret));
      }
      async deleteCredential() {
        return f.store.delete(`${this.service}/${this.account}`);
      }
    },
  };
  return f;
}

test("getKey returns null only when no entry exists", async () => {
  const f = fakeKeyring();
  const p = keyringProvider({ load: async () => f.mod });
  expect(p.id).toBe("keyring");
  expect(await p.getKey()).toBeNull();
});

test("getKey returns the stored bytes", async () => {
  const f = fakeKeyring();
  f.store.set("alexactl/session-key", Array.from(Buffer.alloc(32, 3)));
  const key = await keyringProvider({ load: async () => f.mod }).getKey();
  expect(key!.equals(Buffer.alloc(32, 3))).toBe(true);
});

test("a stored key of the wrong length is a ConfigError", async () => {
  const f = fakeKeyring();
  f.store.set("alexactl/session-key", [1, 2, 3]);
  const err = await keyringProvider({ load: async () => f.mod })
    .getKey()
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ConfigError);
});

test("a locked keyring makes getKey and getOrCreateKey throw and writes no key", async () => {
  const f = fakeKeyring();
  f.behaviour.getError = new Error("locked");
  const p = keyringProvider({ load: async () => f.mod });
  await expect(p.getKey()).rejects.toBeInstanceOf(KeyringError);
  await expect(p.getOrCreateKey()).rejects.toBeInstanceOf(KeyringError);
  expect(f.sets).toEqual([]);
  expect(f.store.size).toBe(0);
});

test("getOrCreateKey creates a 32 byte key and returns the value read back", async () => {
  const f = fakeKeyring();
  const p = keyringProvider({ load: async () => f.mod });
  const key = await p.getOrCreateKey();
  expect(key.length).toBe(32);
  expect(Array.from(key)).toEqual(f.store.get("alexactl/session-key"));
  expect(f.sets).toEqual(["session-key"]);
  expect((await p.getOrCreateKey()).equals(key)).toBe(true);
  expect(f.sets).toHaveLength(1);
});

test("getOrCreateKey returns what the store reads back, not what it generated", async () => {
  const f = fakeKeyring();
  const other = Array.from(Buffer.alloc(32, 0xab));
  f.behaviour.readBackOverride = other;
  const key = await keyringProvider({ load: async () => f.mod }).getOrCreateKey();
  expect(Array.from(key)).toEqual(other);
});

test("concurrent getOrCreateKey calls create the key once", async () => {
  const f = fakeKeyring();
  const p = keyringProvider({ load: async () => f.mod });
  const keys = await Promise.all([p.getOrCreateKey(), p.getOrCreateKey(), p.getOrCreateKey()]);
  expect(f.sets).toHaveLength(1);
  expect(keys[1]!.equals(keys[0]!)).toBe(true);
  expect(keys[2]!.equals(keys[0]!)).toBe(true);
});

test("returned buffers are independent copies", async () => {
  const f = fakeKeyring();
  const p = keyringProvider({ load: async () => f.mod });
  const [a, b] = await Promise.all([p.getOrCreateKey(), p.getOrCreateKey()]);
  a!.fill(0);
  expect(b!.every((x) => x === 0)).toBe(false);
});

test("the linux secret-service pin is passed on every platform", async () => {
  for (const platform of ["linux", "win32", "darwin"] as const) {
    const f = fakeKeyring();
    await keyringProvider({ load: async () => f.mod, platform }).getKey();
    expect(f.seen[0]).toEqual({
      service: "alexactl",
      account: "session-key",
      options: { linux: { store: "secret-service" } },
    });
  }
});

test("a custom account is used", async () => {
  const f = fakeKeyring();
  await keyringProvider({ load: async () => f.mod, account: "session-key:abc" }).getKey();
  expect(f.seen[0]!.account).toBe("session-key:abc");
});

test("keyringAccountFor derives a suffix only when a config dir is given", () => {
  const hex = createHash("sha256").update("/tmp/cfg").digest("hex").slice(0, 8);
  expect(keyringAccountFor("/tmp/cfg", "linux")).toBe(`session-key:${hex}`);
  expect(keyringAccountFor("/tmp/cfg", "darwin")).toBe(`session-key:${hex}`);
  expect(keyringAccountFor(undefined)).toBe("session-key");
  expect(keyringAccountFor("")).toBe("session-key");
});

test("keyringAccountFor hashes a win32 dir with the win32 rules on any host", () => {
  const hex = createHash("sha256").update("E:\\cfg").digest("hex").slice(0, 8);
  expect(keyringAccountFor("E:\\cfg\\", "win32")).toBe(`session-key:${hex}`);
  expect(keyringAccountFor("E:\\cfg", "win32")).toBe(`session-key:${hex}`);
});

test("keyringAccountFor ignores trailing separators and dot segments", () => {
  const plain = keyringAccountFor("/tmp/cfg", "linux");
  expect(keyringAccountFor("/tmp/cfg/", "linux")).toBe(plain);
  expect(keyringAccountFor("/tmp//cfg", "linux")).toBe(plain);
  expect(keyringAccountFor("/tmp/./cfg", "linux")).toBe(plain);
  expect(keyringAccountFor("/tmp/other", "linux")).not.toBe(plain);
});

test("a construction throw maps to KeyringError", async () => {
  const f = fakeKeyring();
  f.behaviour.constructError = new Error("no secret service");
  const err = await keyringProvider({ load: async () => f.mod })
    .getKey()
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(KeyringError);
  expect((err as Error).message).toMatch(/no secret service/);
});

test("a first call throw maps to KeyringError", async () => {
  const f = fakeKeyring();
  f.behaviour.getError = new Error("dbus down");
  await expect(keyringProvider({ load: async () => f.mod }).getKey()).rejects.toBeInstanceOf(
    KeyringError,
  );
});

test("an import failure maps to KeyringError for getKey", async () => {
  const p = keyringProvider({
    load: async () => {
      throw new Error("cannot load");
    },
  });
  await expect(p.getKey()).rejects.toBeInstanceOf(KeyringError);
});

test("probe reports a missing native module with platform and arch", async () => {
  const p = keyringProvider({
    platform: "linux",
    load: async () => {
      throw new Error("cannot load");
    },
  });
  expect(await p.probe()).toEqual({
    available: false,
    detail: `keyring native module not available on linux-${process.arch}`,
  });
});

test("probe does a round trip on a throwaway account and deletes it", async () => {
  const f = fakeKeyring();
  const probe = await keyringProvider({ load: async () => f.mod }).probe();
  expect(probe.available).toBe(true);
  expect(f.seen[0]!.account).toMatch(/^session-key-probe-[0-9a-f]+$/);
  expect(f.store.size).toBe(0);
});

test("probe reports a failing keyring as unavailable", async () => {
  const f = fakeKeyring();
  f.behaviour.getError = new Error("locked");
  const probe = await keyringProvider({ load: async () => f.mod }).probe();
  expect(probe.available).toBe(false);
  expect(probe.detail).toMatch(/locked/);
});

test("a probe that never settles is abandoned after the timeout", async () => {
  const f = fakeKeyring();
  f.behaviour.hang = true;
  const started = Date.now();
  const probe = await keyringProvider({ load: async () => f.mod, probeTimeoutMs: 30 }).probe();
  expect(probe.available).toBe(false);
  expect(probe.detail).toMatch(/did not answer within/);
  expect(Date.now() - started).toBeLessThan(2000);
});

test("real calls are not timed out: a slow getKey still completes", async () => {
  const f = fakeKeyring();
  f.store.set("alexactl/session-key", Array.from(Buffer.alloc(32, 1)));
  const slow: KeyringModule = {
    AsyncEntry: class extends f.mod.AsyncEntry {
      override async getSecret() {
        await new Promise((r) => setTimeout(r, 80));
        return super.getSecret();
      }
    },
  };
  const key = await keyringProvider({ load: async () => slow, probeTimeoutMs: 10 }).getKey();
  expect(key).not.toBeNull();
});

test("chooseKeyProvider prefers env, then key file, then keyring", () => {
  const b64 = Buffer.alloc(32, 1).toString("base64");
  expect(chooseKeyProvider({ ALEXACTL_SESSION_KEY: b64, ALEXACTL_SESSION_KEY_FILE: "/k" }).id).toBe(
    "env",
  );
  expect(chooseKeyProvider({ ALEXACTL_SESSION_KEY_FILE: "/k" }).id).toBe("keyfile");
  expect(chooseKeyProvider({}).id).toBe("keyring");
});

const realKeyring = process.env["ALEXACTL_TEST_KEYRING"] ? test : test.skip;

realKeyring("real native module: create, get, delete of a throwaway account", async () => {
  const account = `session-key-test-${Math.random().toString(16).slice(2)}`;
  const mod = (await import("@napi-rs/keyring")) as unknown as KeyringModule;
  const p = keyringProvider({ account });
  try {
    expect(await p.getKey()).toBeNull();
    const created = await p.getOrCreateKey();
    expect(created.length).toBe(32);
    expect((await p.getKey())!.equals(created)).toBe(true);
  } finally {
    try {
      await new mod.AsyncEntry("alexactl", account, {
        linux: { store: "secret-service" },
      }).deleteCredential();
    } catch {
      // The store may be unreachable; the assertions above already reported that.
    }
  }
});
