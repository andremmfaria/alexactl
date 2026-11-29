import { expect, test } from "@jest/globals";
import { createSessionStore, createSessionStoreFrom } from "../sessionStore.js";
import type { SecretStore } from "../secretStore.js";
import { AuthExpiredError } from "../../utils/errors.js";

test("load returns null when the pass entry is absent", async () => {
  const store = createSessionStore(
    "e",
    {
      passShow: async () => null,
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
  expect(await store.load()).toBeNull();
});

test("load parses stored JSON", async () => {
  const store = createSessionStore(
    "e",
    {
      passShow: async () => JSON.stringify({ cookie: "c", capturedAt: "t" }),
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
  expect(await store.load()).toEqual({ cookie: "c", capturedAt: "t" });
});

test("load rejects invalid JSON with a re-login message", async () => {
  const store = createSessionStore(
    "e",
    {
      passShow: async () => "not json",
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
  const err = await store.load().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/not valid JSON/);
});

test("save adds capturedAt and writes JSON to the configured pass entry", async () => {
  const writes: Array<[string, string]> = [];
  const store = createSessionStore(
    "my/entry",
    {
      passShow: async () => null,
      passInsertMultiline: async (entry, content) => void writes.push([entry, content]),
    },
    { platform: "linux" },
  );
  const saved = await store.save({ cookie: "c" });
  expect(saved.capturedAt).toEqual(expect.any(String));
  expect(writes[0]![0]).toBe("my/entry");
  expect(JSON.parse(writes[0]![1]!).cookie).toBe("c");
});

test("save keeps an existing capturedAt", async () => {
  const store = createSessionStore(
    "e",
    {
      passShow: async () => null,
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
  expect((await store.save({ capturedAt: "2026-01-01T00:00:00.000Z" })).capturedAt).toBe(
    "2026-01-01T00:00:00.000Z",
  );
});

test("pass entry bytes are pretty JSON with two space indent, exactly as before", async () => {
  const writes: string[] = [];
  const store = createSessionStore(
    "e",
    {
      passShow: async () => null,
      passInsertMultiline: async (_entry, content) => void writes.push(content),
    },
    { platform: "linux" },
  );
  const data = { cookie: "c", refreshToken: "r", capturedAt: "2026-01-01T00:00:00.000Z" };
  await store.save(data);
  expect(writes[0]).toBe(JSON.stringify(data, null, 2));
});

function memoryStore(
  id: "pass" | "file",
  location: string,
): SecretStore & { value: string | null } {
  const s = {
    id,
    location,
    value: null as string | null,
    probe: async () => ({ available: true, detail: "memory" }),
    get: async () => s.value,
    set: async (v: string) => {
      s.value = v;
    },
  };
  return s;
}

test("createSessionStoreFrom writes compact JSON when compact is set", async () => {
  const secret = memoryStore("file", "/tmp/session.enc");
  const store = createSessionStoreFrom(secret, { compact: true });
  const saved = await store.save({ cookie: "c", capturedAt: "t" });
  expect(secret.value).toBe(JSON.stringify(saved));
  expect(secret.value).not.toContain("\n");
  expect(await store.load()).toEqual(saved);
});

test("createSessionStoreFrom defaults to pretty JSON", async () => {
  const secret = memoryStore("file", "/tmp/session.enc");
  const store = createSessionStoreFrom(secret);
  const saved = await store.save({ cookie: "c", capturedAt: "t" });
  expect(secret.value).toBe(JSON.stringify(saved, null, 2));
});

test("invalid JSON message names the file location for a file store", async () => {
  const secret = memoryStore("file", "/tmp/session.enc");
  secret.value = "nope";
  const err = await createSessionStoreFrom(secret)
    .load()
    .catch((e: unknown) => e);
  expect((err as Error).message).toMatch(/file "\/tmp\/session\.enc" is not valid JSON/);
});

const SENTINEL = "SENTINEL-SESSION-TEXT-9f3a";

test("invalid JSON from the pass store never puts stored text in the message", async () => {
  const store = createSessionStore(
    "e",
    {
      passShow: async () => SENTINEL,
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
  const err = await store.load().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/not valid JSON/);
  expect((err as Error).message).not.toContain(SENTINEL);
  expect((err as Error).message).not.toMatch(/Unexpected|token/);
});

test("invalid JSON from the file store never puts stored text in the message", async () => {
  const secret = memoryStore("file", "/tmp/session.enc");
  secret.value = `{"a": "${SENTINEL}" nope`;
  const err = await createSessionStoreFrom(secret, { compact: true })
    .load()
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).not.toContain(SENTINEL);
  expect((err as Error).message).not.toMatch(/Unexpected|token|position/);
  expect((err as Error).cause).toBeInstanceOf(SyntaxError);
});
