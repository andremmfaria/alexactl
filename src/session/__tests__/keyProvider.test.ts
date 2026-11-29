import { promises as fs, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "@jest/globals";
import { envKeyProvider, keyFileProvider } from "../keyProvider.js";
import { ConfigError } from "../../utils/errors.js";

const KEY = Buffer.alloc(32, 5);
const B64 = KEY.toString("base64");

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-keys-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

test("envKeyProvider is null when the variable is unset or blank", () => {
  expect(envKeyProvider({})).toBeNull();
  expect(envKeyProvider({ ALEXACTL_SESSION_KEY: "  " })).toBeNull();
});

test("envKeyProvider returns the decoded key", async () => {
  const p = envKeyProvider({ ALEXACTL_SESSION_KEY: B64 })!;
  expect(p.id).toBe("env");
  expect((await p.getKey())!.equals(KEY)).toBe(true);
  expect((await p.getOrCreateKey()).equals(KEY)).toBe(true);
  expect((await p.probe()).available).toBe(true);
});

test("envKeyProvider rejects a wrong length key without echoing it", async () => {
  const bad = Buffer.alloc(16, 1).toString("base64");
  const p = envKeyProvider({ ALEXACTL_SESSION_KEY: bad })!;
  const err = await p.getKey().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(ConfigError);
  expect((err as Error).message).not.toContain(bad);
  const probe = await p.probe();
  expect(probe.available).toBe(false);
  expect(probe.detail).not.toContain(bad);
});

test("envKeyProvider rejects non base64 text", async () => {
  const p = envKeyProvider({ ALEXACTL_SESSION_KEY: "not base64 !!" })!;
  await expect(p.getKey()).rejects.toBeInstanceOf(ConfigError);
});

test("keyFileProvider is null without the variable", () => {
  expect(keyFileProvider({})).toBeNull();
});

test("keyFileProvider trims CRLF and trailing newline", async () => {
  const file = path.join(dir, "k");
  await fs.writeFile(file, `${B64}\r\n`);
  const p = keyFileProvider({ ALEXACTL_SESSION_KEY_FILE: file })!;
  expect(p.id).toBe("keyfile");
  expect((await p.getKey())!.equals(KEY)).toBe(true);
  await fs.writeFile(file, `  ${B64}\n\n`);
  expect((await p.getOrCreateKey()).equals(KEY)).toBe(true);
  expect((await p.probe()).available).toBe(true);
});

test("keyFileProvider returns null for a missing file and getOrCreateKey throws", async () => {
  const p = keyFileProvider({ ALEXACTL_SESSION_KEY_FILE: path.join(dir, "missing") })!;
  expect(await p.getKey()).toBeNull();
  await expect(p.getOrCreateKey()).rejects.toBeInstanceOf(ConfigError);
  expect((await p.probe()).available).toBe(false);
});

test("keyFileProvider rejects a wrong length key", async () => {
  const file = path.join(dir, "k");
  await fs.writeFile(file, Buffer.alloc(8).toString("base64"));
  const p = keyFileProvider({ ALEXACTL_SESSION_KEY_FILE: file })!;
  await expect(p.getKey()).rejects.toBeInstanceOf(ConfigError);
  expect((await p.probe()).available).toBe(false);
});
