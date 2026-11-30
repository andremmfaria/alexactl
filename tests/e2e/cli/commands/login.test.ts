import { chmodSync, writeFileSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";
import {
  SEED_ADP_TOKEN,
  SEED_PRIVATE_KEY,
  SEED_REFRESH_TOKEN,
  seedSession,
} from "../../../support/secrets.js";

const DAY_MS = 24 * 60 * 60 * 1000;
// Tokens older than a day make alexa-remote2 take its refresh path against the mock, which is what
// rewrites the session; a fresh one would never be rewritten and prove nothing about persistence.
const importable = () => JSON.stringify(seedSession(Date.now() - 2 * DAY_MS));

// Two reads against the refreshing mock, then the stored session must still be complete.
async function expectUsableAndComplete(sb: Parameters<Parameters<typeof withSandbox>[1]>[0]) {
  for (let i = 0; i < 2; i++) {
    const read = await sb.run(["inventory", "--json"]);
    if (read.code !== 0) throw new Error(JSON.stringify(read));
    sb.expectReadOnly(read);
    sb.expectClean(read);
    expect(read.stderr).not.toMatch(/login|proxy|AUTH/i);
  }
  const stored = await sb.readSession();
  expect(stored["refreshToken"]).toBe(SEED_REFRESH_TOKEN);
  expect(typeof stored["loginCookie"]).toBe("string");
  expect(stored["localCookie"]).toEqual(expect.stringContaining("E2E-MINTED-SESSION-ID"));
  expect(stored["macDms"]).toEqual({
    adp_token: SEED_ADP_TOKEN,
    device_private_key: SEED_PRIVATE_KEY,
  });
}

test("login check reports a stored session without printing its contents", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["--json", "login", "check"]);
    expect(run.code).toBe(0);
    const result = parseJson<{ present: boolean; capturedAt: string | null }>(run.stdout);
    expect(result.present).toBe(true);
    expect(result.capturedAt).not.toBeNull();
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("login check without a session exits 1 and says so", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const run = await sb.run(["login", "check"]);
    expect(run.code).toBe(1);
    expect(run.stdout).toContain("No session found");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("login --session-file imports a session, prints no secret and the next runs keep it complete", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const file = path.join(sb.dir, "exported.json");
    writeFileSync(file, importable(), { mode: 0o600 });
    chmodSync(file, 0o600);
    const run = await sb.run(["login", "--session-file", file]);
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("imported and stored");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
    await expectUsableAndComplete(sb);
  });
});

test("login --session-stdin imports a session from stdin and the next runs keep it complete", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const run = await sb.run(["login", "--session-stdin"], {}, `${importable()}\n`);
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("imported and stored");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
    await expectUsableAndComplete(sb);
  });
});

test("login --session-file refuses a file that other users can read and stores nothing", async () => {
  if (process.platform === "win32") return; // no mode bits to check
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const file = path.join(sb.dir, "exported.json");
    writeFileSync(file, importable());
    chmodSync(file, 0o644);
    const run = await sb.run(["login", "--session-file", file]);
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain("readable by other users");
    sb.expectClean(run);
    expect((await sb.run(["login", "check"])).code).toBe(1);
  });
});

test("login --session-stdin refuses a bare refresh token or cookie string and stores nothing", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const run = await sb.run(["login", "--session-stdin"], {}, `${SEED_REFRESH_TOKEN}\n`);
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain("bare cookie string cannot work");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
    expect((await sb.run(["login", "check"])).code).toBe(1);
  });
});

test("login --session-stdin refuses an incomplete session and stores nothing", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const session = { ...seedSession(), macDms: undefined };
    const run = await sb.run(["login", "--session-stdin"], {}, JSON.stringify(session));
    expect(run.code).not.toBe(0);
    expect(run.stderr).toContain("macDms");
    sb.expectClean(run);
    expect((await sb.run(["login", "check"])).code).toBe(1);
  });
});

test("login --session-file cannot be combined with --lan or --session-stdin", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    for (const extra of [["--lan"], ["--session-stdin"]]) {
      const run = await sb.run(["login", "--session-file", "x", ...extra], {}, "");
      expect(run.code).not.toBe(0);
      expect(run.stderr).toContain("only one of");
      expect(run.requests).toEqual([]);
    }
  });
});

test("a read command without a session exits 2 (auth expired) and sends nothing", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const run = await sb.run(["inventory", "--json"]);
    expect(run.code).toBe(2);
    expect(run.stderr).toContain("hint:");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("session export without --yes prints no secret and with --yes round trips through login --session-stdin", async () => {
  await withSandbox({ seed: true }, async (source) => {
    const dry = await source.run(["session", "export"]);
    expect(dry.code).toBe(0);
    expect(dry.stdout).toContain("Dry run");
    expect(dry.requests).toEqual([]);
    source.expectClean(dry);

    const exported = await source.run(["session", "export", "--yes"]);
    expect(exported.code).toBe(0);
    expect(exported.stderr).toContain("WARNING");
    expect(exported.requests).toEqual([]);
    const session = parseJson<Record<string, unknown>>(exported.stdout);
    expect(session["refreshToken"]).toBe(SEED_REFRESH_TOKEN);

    await withSandbox({ seed: false, keyOnly: true }, async (target) => {
      const run = await target.run(["login", "--session-stdin"], {}, exported.stdout);
      expect(run.code).toBe(0);
      target.expectClean(run);
      const stored = await target.readSession();
      expect(stored["macDms"]).toEqual({
        adp_token: SEED_ADP_TOKEN,
        device_private_key: SEED_PRIVATE_KEY,
      });
    });
  });
});

test("session export without a session exits 2 and prints nothing", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const run = await sb.run(["session", "export", "--yes"]);
    expect(run.code).toBe(2);
    expect(run.stdout).toBe("");
  });
});
