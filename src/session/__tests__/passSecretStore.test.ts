import { expect, test } from "@jest/globals";
import { PassSecretStore } from "../passSecretStore.js";
import type { PassClient } from "../pass.js";
import { ConfigError } from "../../utils/errors.js";

const noPass: PassClient = {
  passShow: async () => null,
  passInsertMultiline: async () => undefined,
};

test("refuses to construct on win32", () => {
  expect(() => new PassSecretStore("e", noPass, { platform: "win32" })).toThrow(ConfigError);
});

test("get and set delegate to the pass client with the entry name", async () => {
  const calls: string[] = [];
  const store = new PassSecretStore(
    "my/entry",
    {
      passShow: async (e) => (calls.push(`show ${e}`), "value"),
      passInsertMultiline: async (e, c) => void calls.push(`insert ${e} ${c}`),
    },
    { platform: "linux" },
  );
  expect(store.id).toBe("pass");
  expect(store.location).toBe("my/entry");
  expect(await store.get()).toBe("value");
  await store.set("v");
  expect(calls).toEqual(["show my/entry", "insert my/entry v"]);
});

test("probe reports unavailable when pass does not answer", async () => {
  const store = new PassSecretStore("e", noPass, {
    platform: "linux",
    passResponds: async () => false,
    fileExists: () => true,
  });
  expect((await store.probe()).available).toBe(false);
});

test("probe checks the entry file under PASSWORD_STORE_DIR without decrypting", async () => {
  const seen: string[] = [];
  let shown = 0;
  const store = new PassSecretStore(
    "alexactl/session",
    {
      passShow: async () => (shown++, null),
      passInsertMultiline: async () => undefined,
    },
    {
      platform: "linux",
      env: { PASSWORD_STORE_DIR: "/store" },
      home: "/home/u",
      passResponds: async () => true,
      fileExists: (f) => (seen.push(f), true),
    },
  );
  expect((await store.probe()).available).toBe(true);
  expect(seen).toEqual(["/store/alexactl/session.gpg"]);
  expect(shown).toBe(0);
});

test("probe falls back to ~/.password-store and reports a missing entry", async () => {
  const seen: string[] = [];
  const store = new PassSecretStore("e", noPass, {
    platform: "linux",
    env: {},
    home: "/home/u",
    passResponds: async () => true,
    fileExists: (f) => (seen.push(f), false),
  });
  const probe = await store.probe();
  expect(probe.available).toBe(false);
  expect(seen).toEqual(["/home/u/.password-store/e.gpg"]);
});
