import { ErrorCode, AUTH_HINT } from "./types.js";

const EXIT_CODES: Record<ErrorCode, number> = {
  [ErrorCode.Unknown]: 1,
  [ErrorCode.AuthExpired]: 2,
  [ErrorCode.EndpointRetired]: 3,
  [ErrorCode.RateLimited]: 4,
  [ErrorCode.ResponseShape]: 5,
  [ErrorCode.VerificationFailed]: 6,
  [ErrorCode.Config]: 7,
  [ErrorCode.Usage]: 64,
};

export class AlexaError extends Error {
  readonly code: ErrorCode;
  readonly exitCode: number;
  // Operator advice shown under the message by the top-level handler.
  readonly hint: string | undefined;

  constructor(message: string, options: { code?: ErrorCode; cause?: unknown; hint?: string } = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = new.target.name;
    this.code = options.code ?? ErrorCode.Unknown;
    this.exitCode = EXIT_CODES[this.code];
    this.hint = options.hint;
  }
}

export class AuthExpiredError extends AlexaError {
  constructor(message: string = AUTH_HINT, cause?: unknown) {
    super(message, { code: ErrorCode.AuthExpired, cause, hint: 'Run "alexactl login".' });
  }
}

export class EndpointRetiredError extends AlexaError {
  readonly endpoint: string;
  constructor(endpoint: string, status: number, cause?: unknown) {
    super(`Endpoint ${endpoint} answered ${status} with an HTML body; it looks retired.`, {
      code: ErrorCode.EndpointRetired,
      cause,
      hint: "This is not a session problem. The endpoint may have been removed by Amazon.",
    });
    this.endpoint = endpoint;
  }
}

// 403 (or an HTML page where JSON was expected) is genuinely ambiguous: Amazon answers it for an
// expired session or stale CSRF as well as for a retired endpoint or User-Agent filtering. It uses
// the EndpointRetired code and exit status but is never treated as an expired session, so it can
// neither trigger a relogin nor be retried.
export class AmbiguousForbiddenError extends AlexaError {
  readonly endpoint: string;
  constructor(endpoint: string, detail: string, cause?: unknown) {
    super(
      `Endpoint ${endpoint} was refused (${detail}). This may be an expired session (AuthExpired) ` +
        "or a retired endpoint (EndpointRetired); alexactl cannot tell which.",
      {
        code: ErrorCode.EndpointRetired,
        cause,
        hint:
          'Run "alexactl login check" and a read-only command such as "alexactl groups list" to ' +
          'tell them apart. Do not re-run "alexactl login" in a loop: each fresh login can ' +
          "register another device on the account. If this was a write, its outcome is unknown; " +
          "check with the matching list command.",
      },
    );
    this.endpoint = endpoint;
  }
}

export class RateLimitedError extends AlexaError {
  readonly retryAfterMs: number | undefined;
  constructor(retryAfterMs?: number, cause?: unknown) {
    super("Amazon rate limited the request (429 / too many requests).", {
      code: ErrorCode.RateLimited,
      cause,
      hint: "Wait a while and retry.",
    });
    this.retryAfterMs = retryAfterMs;
  }
}

export class ResponseShapeError extends AlexaError {
  readonly endpoint: string;
  constructor(endpoint: string, detail: string, cause?: unknown) {
    super(`Unexpected response shape from ${endpoint}: ${detail}`, {
      code: ErrorCode.ResponseShape,
      cause,
      hint: "Amazon may have changed the response or rejected the body.",
    });
    this.endpoint = endpoint;
  }
}

export class VerificationFailedError extends AlexaError {
  readonly operation: string;
  readonly expected: string;
  readonly observed: string;
  constructor(operation: string, expected: string, observed: string) {
    super(
      `${operation} reported success but verification failed: expected ${expected}, observed ${observed}.`,
      {
        code: ErrorCode.VerificationFailed,
        hint: "The write may have been a no-op. Check the account state with the matching list command.",
      },
    );
    this.operation = operation;
    this.expected = expected;
    this.observed = observed;
  }
}

export class ConfigError extends AlexaError {
  constructor(message: string, cause?: unknown) {
    super(message, { code: ErrorCode.Config, cause });
  }
}

// The OS keyring failed (locked, unreachable, access denied). Distinct from "no entry", which is
// a null key. Never carries key material.
export class KeyringError extends AlexaError {
  constructor(message: string, cause?: unknown) {
    super(message, {
      code: ErrorCode.Config,
      cause,
      hint:
        "The OS keyring could not be used. Unlock it, or run alexactl session keygen --out <file> " +
        "and set ALEXACTL_SESSION_KEY_FILE.",
    });
  }
}

export class UsageError extends AlexaError {
  constructor(message: string) {
    super(message, { code: ErrorCode.Usage, hint: "Run with --help for usage." });
  }
}

const SESSION_HINTS = /csrf|cookie|token|sign.?in|session/i;

// True when a body is an HTML document, which an API path never legitimately returns.
export function looksLikeHtml(body: unknown): boolean {
  return typeof body === "string" && /^\s*<(!doctype|html|head|body)/i.test(body);
}

// Status + content type + (optional) body decide the class. 401 is the only plain auth signal.
// A 403 is ambiguous when the body is HTML or mentions CSRF/cookie/session; only a 404 with an
// HTML body is read as a retired endpoint. A bare 403 stays a plain AlexaError.
export function classifyHttpFailure(
  status: number,
  contentType: string | undefined,
  path: string,
  cause?: unknown,
  body?: string,
): AlexaError {
  const html = /text\/html/i.test(contentType ?? "") || looksLikeHtml(body);
  if (status === 401) return new AuthExpiredError(AUTH_HINT, cause);
  if (status === 429) return new RateLimitedError(undefined, cause);
  if (status === 404 && html) return new EndpointRetiredError(path, status, cause);
  if (status === 403 && (html || SESSION_HINTS.test(body ?? ""))) {
    return new AmbiguousForbiddenError(path, "HTTP 403", cause);
  }
  return new AlexaError(`HTTP ${status} from ${path}`, { cause });
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

export function toError(err: unknown): Error {
  return err instanceof Error ? err : new Error(String(err));
}
