import { expect, test } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadConfig } from "../config.js";
import { ConfigError } from "../errors.js";

function tmpConfig(content?: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-cfg-"));
  const file = path.join(dir, "config.json");
  if (content !== undefined) fs.writeFileSync(file, content);
  return file;
}

test("defaults: region amazon.co.uk, rate limit 600ms, pass entry, API UA postfix, log level", async () => {
  const config = await loadConfig({ configFile: tmpConfig(), env: {} });
  expect(config.region).toBe("amazon.co.uk");
  expect(config.alexaServiceHost).toBe("alexa.amazon.co.uk");
  expect(config.minRequestIntervalMs).toBe(600);
  expect(config.passEntryName).toBe("alexactl/session");
  expect(config.apiUserAgentPostfix).toBe("Agent/alexactl");
  expect(config.userAgent).toBe(config.apiUserAgentPostfix);
  expect(config.logLevel).toBe("warn");
  expect(config.proxyPort).toBe(3350);
});

test("secretBackend defaults to auto, comes from the env, and rejects unknown values", async () => {
  expect((await loadConfig({ configFile: tmpConfig(), env: {} })).secretBackend).toBe("auto");
  const fromEnv = await loadConfig({
    configFile: tmpConfig(JSON.stringify({ secretBackend: "pass" })),
    env: { ALEXACTL_SECRET_BACKEND: "file" },
  });
  expect(fromEnv.secretBackend).toBe("file");
  const fromFile = await loadConfig({
    configFile: tmpConfig(JSON.stringify({ secretBackend: "pass" })),
    env: {},
  });
  expect(fromFile.secretBackend).toBe("pass");
  await expect(
    loadConfig({ configFile: tmpConfig(), env: { ALEXACTL_SECRET_BACKEND: "keychain" } }),
  ).rejects.toThrow(/secretBackend/);
});

test("region bundle is applied atomically", async () => {
  const config = await loadConfig({
    configFile: tmpConfig(),
    env: {},
    overrides: { region: "amazon.com" },
  });
  expect(config.amazonPage).toBe("amazon.com");
  expect(config.alexaServiceHost).toBe("alexa.amazon.com");
  expect(config.acceptLanguage).toBe("en-US");
});

test("precedence: file < env < flags", async () => {
  const file = tmpConfig(JSON.stringify({ passEntryName: "from/file", logLevel: "info" }));
  const env = { ALEXACTL_PASS_ENTRY_NAME: "from/env", ALEXACTL_LOG_LEVEL: "debug" };
  const config = await loadConfig({
    configFile: file,
    env,
    overrides: { passEntryName: "from/flag" },
  });
  expect(config.passEntryName).toBe("from/flag");
  expect(config.logLevel).toBe("debug");
});

test("config file values are read through cosmiconfig", async () => {
  const file = tmpConfig(JSON.stringify({ region: "amazon.ie", minRequestIntervalMs: 900 }));
  const config = await loadConfig({ configFile: file, env: {} });
  expect(config.region).toBe("amazon.ie");
  expect(config.minRequestIntervalMs).toBe(900);
});

test("undefined overrides are ignored", async () => {
  const config = await loadConfig({
    configFile: tmpConfig(),
    env: {},
    overrides: { region: undefined },
  });
  expect(config.region).toBe("amazon.co.uk");
});

test("unknown region is a ConfigError listing known regions", async () => {
  const promise = loadConfig({
    configFile: tmpConfig(),
    env: {},
    overrides: { region: "amazon.xx" },
  });
  await expect(promise).rejects.toBeInstanceOf(ConfigError);
  await expect(promise).rejects.toThrow(/amazon\.co\.uk/);
});

test("unknown keys fail with the offending key named", async () => {
  const file = tmpConfig(JSON.stringify({ passEntryNme: "typo" }));
  await expect(loadConfig({ configFile: file, env: {} })).rejects.toThrow(/passEntryNme/);
});

test("rate limit has a floor so a typo cannot disable it", async () => {
  const file = tmpConfig(JSON.stringify({ minRequestIntervalMs: 0 }));
  await expect(loadConfig({ configFile: file, env: {} })).rejects.toThrow(/minRequestIntervalMs/);
});

test("malformed config file is a ConfigError", async () => {
  await expect(loadConfig({ configFile: tmpConfig("{nope"), env: {} })).rejects.toBeInstanceOf(
    ConfigError,
  );
});
