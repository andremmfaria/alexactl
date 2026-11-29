import { AuthExpiredError } from "../utils/errors.js";
import { passClient, type PassClient } from "./pass.js";
import { PassSecretStore, type PassSecretStoreDeps } from "./passSecretStore.js";
import type { SecretStore } from "./secretStore.js";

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

// Pretty JSON is the default so the legacy pass entry stays byte for byte unchanged; the file
// store passes compact: true.
export function createSessionStoreFrom(
  secret: SecretStore,
  opts: { compact?: boolean } = {},
): SessionStore {
  const where = secret.id === "pass" ? "pass entry" : "file";
  return {
    async load() {
      const raw = await secret.get();
      if (!raw) return null;
      try {
        return JSON.parse(raw) as Session;
      } catch (err) {
        // JSON.parse messages quote a snippet of the input, which is session text, so the message
        // stays static and the parse error only travels as the cause (nothing prints causes).
        throw new AuthExpiredError(
          `Stored session at ${where} "${secret.location}" is not valid JSON. ` +
            'Re-run "alexactl login" to recapture it.',
          err,
        );
      }
    },
    async save(data) {
      const payload: Session = { ...data, capturedAt: data.capturedAt || new Date().toISOString() };
      await secret.set(opts.compact ? JSON.stringify(payload) : JSON.stringify(payload, null, 2));
      return payload;
    },
  };
}

export function createSessionStore(
  passEntryName: string,
  pass: PassClient = passClient,
  deps: PassSecretStoreDeps = {},
): SessionStore {
  return createSessionStoreFrom(new PassSecretStore(passEntryName, pass, deps));
}
