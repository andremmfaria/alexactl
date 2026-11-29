import { createHash } from "node:crypto";
import { promises as fs, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "@jest/globals";
import { FileSecretStore } from "../fileSecretStore.js";
import type { KeyProvider } from "../keyProvider.js";
import { AuthExpiredError, ConfigError } from "../../utils/errors.js";

const SECRET = "SENTINEL-SESSION-VALUE";
const KEY_BYTES = Buffer.alloc(32, 7);
const OTHER_KEY_BYTES = Buffer.alloc(32, 9);
const KID = createHash("sha256").update(KEY_BYTES).digest().subarray(0, 8).toString("hex");

interface FakeKeys extends KeyProvider {
  calls: string[];
  stored: Buffer | null;
}

function fakeKeys(initial: Buffer | null = KEY_BYTES): FakeKeys {
  const keys: FakeKeys = {
    id: "keyfile",
    calls: [],
    stored: initial,
    probe: async () => ({ available: true, detail: "fake" }),
    getKey: async () => {
      keys.calls.push("getKey");
      return keys.stored === null ? null : Buffer.from(keys.stored);
    },
    getOrCreateKey: async () => {
      keys.calls.push("getOrCreateKey");
      keys.stored ??= Buffer.alloc(32, 7);
      return Buffer.from(keys.stored);
    },
  };
  return keys;
}

let dir: string;
let file: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-filestore-"));
  file = path.join(dir, "session.enc");
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

async function readEnvelope(): Promise<Record<string, unknown>> {
  return JSON.parse(await fs.readFile(file, "utf8")) as Record<string, unknown>;
}

async function tamper(patch: (e: Record<string, unknown>) => void): Promise<void> {
  const e = await readEnvelope();
  patch(e);
  await fs.writeFile(file, JSON.stringify(e));
}

function flip(b64: string): string {
  const b = Buffer.from(b64, "base64");
  b[0] = (b[0] ?? 0) ^ 0xff;
  return b.toString("base64");
}

function assertNoLeak(err: unknown): void {
  const m = (err as Error).message;
  expect(m).not.toContain(SECRET);
  expect(m).not.toContain(KID);
  expect(m).not.toContain(KEY_BYTES.toString("base64"));
  expect(m).not.toContain(KEY_BYTES.toString("hex"));
}

test("get returns null when the file is missing", async () => {
  expect(await new FileSecretStore(file, fakeKeys()).get()).toBeNull();
});

test("roundtrip stores compact JSON and decrypts back", async () => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  const raw = await fs.readFile(file, "utf8");
  expect(raw).not.toContain(SECRET);
  expect(raw).not.toContain("\n");
  expect(Object.keys(JSON.parse(raw)).sort()).toEqual(["alg", "ct", "iv", "kid", "tag", "v"]);
  expect(await store.get()).toBe(SECRET);
});

test("probe reflects file presence without touching the key", async () => {
  const keys = fakeKeys();
  const store = new FileSecretStore(file, keys);
  expect((await store.probe()).available).toBe(false);
  await store.set("x");
  keys.calls.length = 0;
  expect((await store.probe()).available).toBe(true);
  expect(keys.calls).toEqual([]);
});

test("two writes of the same value use different IVs", async () => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  const first = await readEnvelope();
  await store.set(SECRET);
  const second = await readEnvelope();
  expect(first["iv"]).not.toBe(second["iv"]);
});

test.each(["ct", "tag", "iv"])("tampered %s fails as corrupted", async (field) => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  await tamper((e) => (e[field] = flip(e[field] as string)));
  const err = await store.get().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/corrupted or was modified; run alexactl login/);
  assertNoLeak(err);
});

test("tampered alg fails", async () => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  await tamper((e) => (e["alg"] = "aes-128-gcm"));
  const err = await store.get().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  assertNoLeak(err);
});

test("tampered kid fails as a different key", async () => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  await tamper((e) => (e["kid"] = "0000000000000000"));
  const err = await store.get().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/different key/);
  assertNoLeak(err);
});

test("a lower v fails and the header is bound by the AAD", async () => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  await tamper((e) => (e["v"] = 0));
  await expect(store.get()).rejects.toBeInstanceOf(AuthExpiredError);
});

test("unknown newer v gives the upgrade message and never the replace hint", async () => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  const before = await fs.readFile(file, "utf8");
  await tamper((e) => (e["v"] = 2));
  const err = await store.get().catch((e: unknown) => e);
  expect((err as Error).message).toMatch(/written by a newer alexactl \(format v2\); upgrade/);
  expect((err as Error).message).not.toMatch(/login|replace/);
  expect(before).not.toBe(await fs.readFile(file, "utf8"));
});

test("kid mismatch names the active key source and not the key id", async () => {
  await new FileSecretStore(file, fakeKeys(OTHER_KEY_BYTES)).set(SECRET);
  const err = await new FileSecretStore(file, fakeKeys()).get().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/different key than the active key source \(keyfile\)/);
  assertNoLeak(err);
  expect((err as Error).message).not.toContain(
    createHash("sha256").update(OTHER_KEY_BYTES).digest().subarray(0, 8).toString("hex"),
  );
});

test("matching kid with a bad tag gives the corrupted message", async () => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  await tamper((e) => (e["ct"] = flip(e["ct"] as string)));
  const err = await store.get().catch((e: unknown) => e);
  expect((err as Error).message).toMatch(/corrupted or was modified/);
  expect((err as Error).message).not.toMatch(/different key/);
});

test("missing key with an existing file fails with the hint and creates no key", async () => {
  await new FileSecretStore(file, fakeKeys()).set(SECRET);
  const keys = fakeKeys(null);
  const err = await new FileSecretStore(file, keys).get().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ConfigError);
  expect((err as Error).message).toMatch(/ALEXACTL_SESSION_KEY_FILE/);
  expect(keys.stored).toBeNull();
  expect(keys.calls).toEqual(["getKey"]);
  assertNoLeak(err);
});

test("first save calls getOrCreateKey before the atomic write", async () => {
  const events: string[] = [];
  const keys = fakeKeys(null);
  const orig = keys.getOrCreateKey;
  keys.getOrCreateKey = async () => {
    events.push("key");
    return orig();
  };
  const store = new FileSecretStore(file, keys, {
    fs: {
      ...fs,
      open: async (...args: Parameters<typeof fs.open>) => {
        events.push("write");
        return fs.open(...args);
      },
    },
  });
  await store.set(SECRET);
  expect(events).toEqual(["key", "write"]);
});

test("a failing atomic write leaves no session file", async () => {
  const store = new FileSecretStore(file, fakeKeys(null), {
    fs: {
      ...fs,
      open: async () => {
        throw new Error("boom");
      },
    },
  });
  await expect(store.set(SECRET)).rejects.toThrow("boom");
  await expect(fs.stat(file)).rejects.toMatchObject({ code: "ENOENT" });
  expect(await fs.readdir(dir)).toEqual([]);
});

test("set creates the parent directory", async () => {
  const nested = path.join(dir, "a", "b", "session.enc");
  const store = new FileSecretStore(nested, fakeKeys());
  await store.set(SECRET);
  expect(await store.get()).toBe(SECRET);
});

test("a wrong length key from the provider surfaces as a ConfigError", async () => {
  const keys = fakeKeys();
  keys.getOrCreateKey = async () => {
    throw new ConfigError("wrong length");
  };
  await expect(new FileSecretStore(file, keys).set(SECRET)).rejects.toBeInstanceOf(ConfigError);
});

test("files over 1 MiB are rejected before parsing", async () => {
  await fs.writeFile(file, " ".repeat(1024 * 1024 + 1));
  const err = await new FileSecretStore(file, fakeKeys()).get().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/not a valid session file/);
});

test("extra or missing fields are rejected", async () => {
  const store = new FileSecretStore(file, fakeKeys());
  await store.set(SECRET);
  await tamper((e) => (e["extra"] = "x"));
  await expect(store.get()).rejects.toThrow(/not a valid session file/);
  await store.set(SECRET);
  await tamper((e) => delete e["tag"]);
  await expect(store.get()).rejects.toThrow(/not a valid session file/);
});

test("garbage that is not JSON does not echo file content", async () => {
  await fs.writeFile(file, "SENTINEL-GARBAGE");
  const err = await new FileSecretStore(file, fakeKeys()).get().catch((e: unknown) => e);
  expect((err as Error).message).not.toContain("SENTINEL-GARBAGE");
  expect((err as Error).message).toMatch(/not a valid session file/);
});

test("overlapping set calls serialise and the last call wins", async () => {
  const active = { n: 0, max: 0 };
  const store = new FileSecretStore(file, fakeKeys(), {
    fs: {
      ...fs,
      open: async (...args: Parameters<typeof fs.open>) => {
        active.n++;
        active.max = Math.max(active.max, active.n);
        await new Promise((r) => setTimeout(r, 10));
        active.n--;
        return fs.open(...args);
      },
    },
  });
  await Promise.all([store.set("one"), store.set("two"), store.set("three")]);
  expect(active.max).toBe(1);
  expect(await store.get()).toBe("three");
});

test("a failed set does not block later sets", async () => {
  let fail = true;
  const store = new FileSecretStore(file, fakeKeys(), {
    fs: {
      ...fs,
      open: async (...args: Parameters<typeof fs.open>) => {
        if (fail) throw new Error("boom");
        return fs.open(...args);
      },
    },
  });
  await expect(store.set("a")).rejects.toThrow("boom");
  fail = false;
  await store.set("b");
  expect(await store.get()).toBe("b");
});
