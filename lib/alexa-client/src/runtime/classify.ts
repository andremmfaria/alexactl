import type { HttpResponse, LibError, LibErrorKind, OperationRef } from "./types.js";

// D7 classifyResponse. Pure: reads status, content type and body, never headers or cookies, and
// never copies body text into the error (a body may carry session details). The behavior is the
// union of alexactl's classifyHttpFailure (status based) and classifyLibError (status-less,
// message based), pinned by the golden table in spec/golden/classify.json.

/** A response plus, for a bridge that sees only an error text, that message. */
export type ClassifyInput = HttpResponse & { readonly message?: string | undefined };

const SESSION_HINTS = /csrf|cookie|token|sign.?in|session/i;
const TOO_MANY = /too many requests/i;
const CAPTCHA = /captcha|robot check|type the characters you see|enter the characters you see/i;

function looksLikeHtml(body: unknown): boolean {
  return typeof body === "string" && /^\s*<(!doctype|html|head|body)/i.test(body);
}

function bodyText(body: unknown): string {
  return typeof body === "string" ? body : "";
}

// True when a parsed GraphQL envelope carries a "Too many requests" error message.
function graphqlThrottled(body: unknown): boolean {
  if (typeof body !== "object" || body === null) return false;
  const errors = (body as { errors?: unknown }).errors;
  if (!Array.isArray(errors)) return false;
  return errors.some((item: unknown) => {
    if (typeof item !== "object" || item === null) return false;
    const message = (item as { message?: unknown }).message;
    return typeof message === "string" && TOO_MANY.test(message);
  });
}

const MESSAGES: Record<LibErrorKind, string> = {
  auth: "unauthorized",
  retired: "endpoint answered an HTML page; it looks retired",
  ambiguousForbidden: "refused: expired session or retired endpoint, cannot tell which",
  rateLimited: "too many requests",
  shape: "body is not JSON",
  graphqlErrors: "graphql errors",
  transport: "request failed",
  captcha: "captcha page",
};

export function classifyResponse(res: ClassifyInput, op: OperationRef): LibError | null {
  const message = res.message ?? "";
  const body = res.body;
  const text = bodyText(body);
  const hasStatus = res.status !== undefined;
  // Without a status the alexa-remote2 bridge only has an error text; read the code from it.
  const status =
    res.status ??
    (/\b401\b/.test(message)
      ? 401
      : /\b429\b/.test(message)
        ? 429
        : /\b403\b/.test(message)
          ? 403
          : undefined);
  const html = /text\/html/i.test(res.contentType ?? "") || looksLikeHtml(body);
  const make = (kind: LibErrorKind): LibError => ({
    kind,
    message: MESSAGES[kind],
    operation: op.id,
    ...(res.status !== undefined ? { status: res.status } : {}),
  });

  if (status === 401) return make("auth");
  if (status === 429) return make("rateLimited");
  if (!hasStatus && TOO_MANY.test(message)) return make("rateLimited");
  if (!hasStatus && TOO_MANY.test(text)) return make("rateLimited");
  if (graphqlThrottled(body)) return make("rateLimited");
  if (html && CAPTCHA.test(text)) return make("captcha");
  if (status === 404 && html) return make("retired");
  // 403 is ambiguous (D7, R-002): Amazon sends it for an expired session or stale csrf as well as
  // for a retired endpoint or user agent filtering, so it is never plain auth.
  if (status === 403 && (html || SESSION_HINTS.test(text))) return make("ambiguousForbidden");
  if (status === 403 && !hasStatus) return make("ambiguousForbidden");
  if (html) return make("ambiguousForbidden");
  if (status !== undefined && status >= 400) return make("transport");
  if (typeof body === "string") return make("shape");
  if (!hasStatus && message !== "") return make("transport");
  return null;
}
