import { expect, test } from "@jest/globals";
import type { AlexaCookie } from "alexa-cookie2";
import { startLoginProxy } from "../authProxy.js";
import { loadConfig } from "../../utils/config.js";

const config = () => loadConfig({ env: {}, configFile: "/nonexistent/config.json" });

test("proxy is forced proxyOnly and resolves once a csrf result arrives", async () => {
  let seen: Record<string, unknown> = {};
  let stopped = 0;
  const lib: AlexaCookie = {
    generateAlexaCookie(opts, cb) {
      seen = opts;
      cb("open this URL");
      cb(undefined, { csrf: "x", cookie: "y" });
    },
    stopProxyServer: () => void stopped++,
  };
  const result = await startLoginProxy(await config(), { alexaCookie: lib });
  expect(result.csrf).toBe("x");
  expect(seen["proxyOnly"]).toBe(true);
  expect(seen).not.toHaveProperty("email");
  expect(seen).not.toHaveProperty("password");
  expect(stopped).toBe(1);
});

test("a CAPTCHA failure rejects and is never retried or bypassed", async () => {
  const lib: AlexaCookie = {
    generateAlexaCookie: (_o, cb) => cb(new Error("CAPTCHA required")),
    stopProxyServer: () => undefined,
  };
  await expect(startLoginProxy(await config(), { alexaCookie: lib })).rejects.toThrow(/CAPTCHA/);
});
