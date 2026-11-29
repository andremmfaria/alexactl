import { pino, type Logger, type DestinationStream } from "pino";
import pretty from "pino-pretty";
import type { LogLevel } from "./types.js";

export type { Logger };

// Paths cover the session secrets at top level and up to two levels deep (for example
// { session: { cookie } } and { req: { headers: { cookie } } }).
const SECRET_KEYS = [
  "cookie",
  "localCookie",
  "csrf",
  "refreshToken",
  "macDms",
  "authorization",
  "x-amzn-csrf",
  "adp_token",
  "device_private_key",
  // The session key env var, and the key id field of the encrypted file envelope.
  "ALEXACTL_SESSION_KEY",
  "kid",
];

export const REDACT_PATHS: string[] = SECRET_KEYS.flatMap((key) => {
  const k = /^[A-Za-z_]+$/.test(key) ? key : `["${key}"]`;
  const nested = (prefix: string) => (k.startsWith("[") ? `${prefix}${k}` : `${prefix}.${k}`);
  return [k, nested("*"), nested("*.*"), nested("headers"), nested("*.headers")];
});

export interface LoggerOptions {
  level?: LogLevel;
  // Tests inject a capturing stream; production writes to stderr (fd 2) so stdout stays clean.
  stream?: DestinationStream;
  pretty?: boolean;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? "warn";
  const config = { level, redact: { paths: REDACT_PATHS, censor: "[REDACTED]" } };
  if (options.stream) return pino(config, options.stream);
  const usePretty = options.pretty ?? Boolean(process.stderr.isTTY);
  if (usePretty) {
    return pino(config, pretty({ destination: 2, sync: true, colorize: true }));
  }
  return pino(config, pino.destination({ dest: 2, sync: true }));
}
