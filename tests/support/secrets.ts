// Fake session material. Every value is made up and exists only so the tests can prove it never
// shows up in stdout or stderr. The MINTED values come from the network mock (fixtures/sentinels).
import { readFileSync } from "node:fs";
import path from "node:path";

export const SEED_SESSION_ID = "E2E-SEED-SESSION-ID-7f3a91";
export const SEED_CSRF = "E2E-SEED-CSRF-5c20de";
export const SEED_REFRESH_TOKEN = "Atnr|E2E-SEED-REFRESH-TOKEN-b814aa";
export const SEED_PRIVATE_KEY = "E2E-SEED-PRIVATE-KEY-93d1f0";
export const SEED_ADP_TOKEN = "E2E-SEED-ADP-TOKEN-0a77c2";

export const SEED_REGION = "amazon.co.uk";

// The shape of what alexa-cookie2 returns as formerRegistrationData, with fake values.
export function seedSession(now: number = Date.now()): Record<string, unknown> {
  const cookie = `session-id=${SEED_SESSION_ID}; csrf=${SEED_CSRF}`;
  // No "cookie" field: alexa-cookie2 registration data carries localCookie, and alexa-remote2 only
  // keeps macDms from the localCookie branch.
  return {
    localCookie: cookie,
    csrf: SEED_CSRF,
    refreshToken: SEED_REFRESH_TOKEN,
    loginCookie: `frc=E2E-FRC; map-md=E2E-MAPMD; session-id=${SEED_SESSION_ID}`,
    macDms: { device_private_key: SEED_PRIVATE_KEY, adp_token: SEED_ADP_TOKEN },
    amazonPage: SEED_REGION,
    dataVersion: 2,
    tokenDate: now,
    region: SEED_REGION,
    capturedAt: new Date(now).toISOString(),
  };
}

const fixtureDir = path.join(process.cwd(), "tests", "support", "fixtures");
const minted = JSON.parse(readFileSync(path.join(fixtureDir, "sentinels.json"), "utf8")) as Record<
  string,
  string
>;

// Strings that must never appear in stdout or stderr. The key file content is added per sandbox.
export const SECRET_STRINGS: readonly string[] = [
  SEED_SESSION_ID,
  SEED_CSRF,
  SEED_REFRESH_TOKEN,
  SEED_PRIVATE_KEY,
  SEED_ADP_TOKEN,
  minted["accessToken"] as string,
  minted["mintedSessionId"] as string,
  minted["mintedCsrf"] as string,
];
