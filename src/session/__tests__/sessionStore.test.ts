import { expect, test } from "@jest/globals";
import { createSessionStore } from "../sessionStore.js";
import { AuthExpiredError } from "../../utils/errors.js";

test("load returns null when the pass entry is absent", async () => {
  const store = createSessionStore("e", {
    passShow: async () => null,
    passInsertMultiline: async () => undefined,
  });
  expect(await store.load()).toBeNull();
});

test("load parses stored JSON", async () => {
  const store = createSessionStore("e", {
    passShow: async () => JSON.stringify({ cookie: "c", capturedAt: "t" }),
    passInsertMultiline: async () => undefined,
  });
  expect(await store.load()).toEqual({ cookie: "c", capturedAt: "t" });
});

test("load rejects invalid JSON with a re-login message", async () => {
  const store = createSessionStore("e", {
    passShow: async () => "not json",
    passInsertMultiline: async () => undefined,
  });
  const err = await store.load().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/not valid JSON/);
});

test("save adds capturedAt and writes JSON to the configured pass entry", async () => {
  const writes: Array<[string, string]> = [];
  const store = createSessionStore("my/entry", {
    passShow: async () => null,
    passInsertMultiline: async (entry, content) => void writes.push([entry, content]),
  });
  const saved = await store.save({ cookie: "c" });
  expect(saved.capturedAt).toEqual(expect.any(String));
  expect(writes[0]![0]).toBe("my/entry");
  expect(JSON.parse(writes[0]![1]!).cookie).toBe("c");
});

test("save keeps an existing capturedAt", async () => {
  const store = createSessionStore("e", {
    passShow: async () => null,
    passInsertMultiline: async () => undefined,
  });
  expect((await store.save({ capturedAt: "2026-01-01T00:00:00.000Z" })).capturedAt).toBe(
    "2026-01-01T00:00:00.000Z",
  );
});
