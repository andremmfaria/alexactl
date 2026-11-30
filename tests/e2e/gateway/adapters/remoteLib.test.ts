import { readFileSync } from "node:fs";
import { expect, test } from "@jest/globals";
import { withSandbox } from "../../../support/sandbox.js";
import {
  SEED_ADP_TOKEN,
  SEED_PRIVATE_KEY,
  SEED_REFRESH_TOKEN,
  SEED_REGION,
  seedSession,
} from "../../../support/secrets.js";

const DAY_MS = 24 * 60 * 60 * 1000;
// Tokens older than a day make alexa-remote2 take its refresh path (the mock serves /auth/token
// and /ap/exchangetoken/cookies), which is what rewrites the session.
const staleSession = () => seedSession(Date.now() - 2 * DAY_MS);

const authRequests = (run: { requests: Array<{ kind: string }> }) =>
  run.requests.filter((r) => r.kind === "auth");

test("a read-only run keeps refreshToken and loginCookie when it persists the refreshed cookie", async () => {
  await withSandbox({ seed: true, session: staleSession() }, async (sb) => {
    const run = await sb.run(["inventory", "--json"]);
    expect(run.code).toBe(0);
    expect(authRequests(run).length).toBeGreaterThan(0);
    sb.expectReadOnly(run);
    sb.expectClean(run);
    expect(run.stderr).not.toContain("incomplete");

    const seeded = staleSession();
    const stored = await sb.readSession();
    expect(stored["refreshToken"]).toBe(SEED_REFRESH_TOKEN);
    // The library merges new cookies into loginCookie, so it may change but must stay present.
    expect(stored["loginCookie"]).toEqual(expect.stringContaining("frc=E2E-FRC"));
    expect(stored["region"]).toBe(SEED_REGION);
    // The refresh minted a new cookie, and the saved session is not the macDms stub.
    expect(stored["localCookie"]).toEqual(expect.stringContaining("E2E-MINTED-SESSION-ID-0002"));
    expect(stored["localCookie"]).not.toBe(seeded["localCookie"]);
    expect(stored["adp_token"]).toBeUndefined();
    expect(stored["device_private_key"]).toBeUndefined();
    expect(stored["macDms"]).toEqual({
      adp_token: SEED_ADP_TOKEN,
      device_private_key: SEED_PRIVATE_KEY,
    });
  });
});

test("a second run after a refresh succeeds without a login proxy", async () => {
  await withSandbox({ seed: true, session: staleSession() }, async (sb) => {
    const first = await sb.run(["inventory", "--json"]);
    expect(first.code).toBe(0);
    sb.expectClean(first);

    // A login proxy would listen on a socket, which the network guard turns into a violation
    // (exit 97) or the CLI into an auth error.
    const second = await sb.run(["inventory", "--json"]);
    expect(second.code).toBe(0);
    sb.expectReadOnly(second);
    sb.expectClean(second);
    expect(second.stderr).not.toMatch(/login|proxy|AUTH/i);

    const stored = await sb.readSession();
    expect(stored["refreshToken"]).toBe(SEED_REFRESH_TOKEN);
    expect(typeof stored["loginCookie"]).toBe("string");
  });
});

test("a fresh session is not refreshed or rewritten", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const before = readFileSync(sb.sessionFile);
    const run = await sb.run(["inventory", "--json"]);
    expect(run.code).toBe(0);
    expect(authRequests(run)).toEqual([]);
    sb.expectClean(run);
    // Real-account finding: the library emits "cookie" for the initial cookie string while
    // cookieData is still null, which used to log "refreshed session is incomplete" every run.
    expect(run.stderr).not.toContain("incomplete");
    expect(readFileSync(sb.sessionFile).equals(before)).toBe(true);
  });
});

test("a dry run leaves session.enc byte-identical even when the cookie is refreshed", async () => {
  await withSandbox({ seed: true, session: staleSession() }, async (sb) => {
    const before = readFileSync(sb.sessionFile);
    const run = await sb.run(["devices", "rename", "G000FAKE1", "Renamed Echo", "--json"]);
    expect(run.code).toBe(0);
    expect(authRequests(run).length).toBeGreaterThan(0);
    sb.expectReadOnly(run);
    sb.expectClean(run);
    expect(readFileSync(sb.sessionFile).equals(before)).toBe(true);

    const dry = await sb.run([
      "devices",
      "rename",
      "G000FAKE1",
      "Renamed Echo",
      "--dry-run",
      "--json",
    ]);
    expect(dry.code).toBe(0);
    expect(readFileSync(sb.sessionFile).equals(before)).toBe(true);
  });
});
