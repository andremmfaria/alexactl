import { AuthExpiredError } from "../utils/errors.js";
import { passClient, type PassClient } from "./pass.js";

// Mirrors alexa-cookie2's "formerRegistrationData" plus a capturedAt timestamp added here.
export interface Session {
  cookie?: string;
  localCookie?: string;
  csrf?: string;
  refreshToken?: string;
  capturedAt?: string;
  // Amazon region the session was captured for; a mismatch with the active region is refused.
  region?: string;
  [key: string]: unknown;
}

export interface SessionStore {
  load(): Promise<Session | null>;
  save(data: Session): Promise<Session>;
}

export function createSessionStore(
  passEntryName: string,
  pass: PassClient = passClient,
): SessionStore {
  return {
    async load() {
      const raw = await pass.passShow(passEntryName);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as Session;
      } catch (err) {
        throw new AuthExpiredError(
          `Stored session at pass entry "${passEntryName}" is not valid JSON. ` +
            `Re-run "alexactl login" to recapture it. (${(err as Error).message})`,
          err,
        );
      }
    },
    async save(data) {
      const payload: Session = { ...data, capturedAt: data.capturedAt || new Date().toISOString() };
      await pass.passInsertMultiline(passEntryName, JSON.stringify(payload, null, 2));
      return payload;
    },
  };
}
