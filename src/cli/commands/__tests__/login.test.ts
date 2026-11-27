import { expect, test } from "@jest/globals";
import { createSessionStore } from "../../../session/sessionStore.js";
import { createRenderer } from "../../render.js";
import { login, loginCheck } from "../login.js";
import { loadConfig } from "../../../utils/config.js";

const render = createRenderer({ json: true, write: () => undefined });
const storeWith = (value: string | null) =>
  createSessionStore("alexactl/session", {
    passShow: async () => value,
    passInsertMultiline: async () => undefined,
  });

test("login check reports an absent session without reading contents", async () => {
  const result = await loginCheck({ store: storeWith(null), render });
  expect(result.present).toBe(false);
  expect(result).not.toHaveProperty("cookie");
});

test("login check reports a present session with only its capture time", async () => {
  const store = storeWith(
    JSON.stringify({ cookie: "super-secret", capturedAt: "2026-01-01T00:00:00.000Z" }),
  );
  const out: string[] = [];
  const result = await loginCheck({
    store,
    render: createRenderer({ json: true, write: (t) => void out.push(t) }),
  });
  expect(result).toEqual({ present: true, capturedAt: "2026-01-01T00:00:00.000Z" });
  expect(out.join("")).not.toContain("super-secret");
});

test("login records the active region in the stored session", async () => {
  const saved: string[] = [];
  const store = createSessionStore("alexactl/session", {
    passShow: async () => null,
    passInsertMultiline: async (_e, content) => void saved.push(content),
  });
  const config = await loadConfig({
    env: {},
    configFile: "/nonexistent/config.json",
    overrides: { region: "amazon.com" },
  });
  await login(
    { config, store, render },
    {
      alexaCookie: {
        generateAlexaCookie: (_o, cb) => cb(undefined, { csrf: "x", cookie: "y" }),
        stopProxyServer: () => undefined,
      },
    },
  );
  expect(JSON.parse(saved[0]!)).toMatchObject({ csrf: "x", region: "amazon.com" });
});
