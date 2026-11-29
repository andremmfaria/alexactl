import { existsSync, readFileSync, statSync } from "node:fs";
import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../support/sandbox.js";

test("session keygen writes a key file, never prints the key, and exits 0", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const run = await sb.run(["session", "keygen", "--out", sb.keyFile]);
    expect(run.code).toBe(0);
    const key = readFileSync(sb.keyFile, "utf8").trim();
    expect(Buffer.from(key, "base64")).toHaveLength(32);
    expect(run.stdout).not.toContain(key);
    expect(run.stderr).not.toContain(key);
    if (process.platform !== "win32") {
      // POSIX only: Windows has no mode bits to assert.
      expect(statSync(sb.keyFile).mode & 0o777).toBe(0o600);
    }
    expect(run.requests).toEqual([]);
  });
});

test("session keygen refuses to overwrite an existing key file", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const before = readFileSync(sb.keyFile, "utf8");
    const run = await sb.run(["session", "keygen", "--out", sb.keyFile]);
    expect(run.code).toBe(7);
    expect(run.stderr).toContain("already exists");
    expect(readFileSync(sb.keyFile, "utf8")).toBe(before);
    expect(run.stderr).not.toContain(before.trim());
  });
});

test("session migrate without --yes is a dry run and writes nothing", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const run = await sb.run(["session", "migrate", "--json"]);
    if (process.platform === "win32") {
      // There is no pass on Windows, so migrate refuses before anything else.
      expect(run.code).toBe(7);
      expect(run.stderr).toContain("no pass session to migrate on Windows");
    } else {
      expect(run.code).toBe(0);
      expect(parseJson<{ applied: boolean }>(run.stdout).applied).toBe(false);
    }
    expect(existsSync(sb.sessionFile)).toBe(false);
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("session migrate refuses to replace an existing session.enc", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["session", "migrate"]);
    // Windows refuses earlier (no pass); POSIX refuses because session.enc exists. Both are exit 7.
    expect(run.code).toBe(7);
    expect(existsSync(sb.sessionFile)).toBe(true);
    sb.expectClean(run);
  });
});
