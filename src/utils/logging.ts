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
  "refresh_token",
  "access_token",
  "set-cookie",
  "Set-Cookie",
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

const REDACTED = "[REDACTED]";

// Free text (error messages, hints) cannot use pino's key paths, so secrets are matched by shape:
// Amazon token prefixes, token fields written as JSON or key=value, and whole Set-Cookie lines.
const TEXT_PATTERNS: Array<[RegExp, string]> = [
  [/\bAtn[ar]\|[^\s"'<>,;]+/g, REDACTED],
  [/(\b(?:refresh_token|access_token)\b["']?\s*[:=]\s*["']?)[^\s"'&,;}]+/gi, `$1${REDACTED}`],
  [/(\bSet-Cookie\b\s*:?\s*)[^\r\n]*/gi, `$1${REDACTED}`],
];

export function redactText(text: string): string {
  return TEXT_PATTERNS.reduce(
    (out, [pattern, replacement]) => out.replace(pattern, replacement),
    text,
  );
}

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
