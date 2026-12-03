// Ports and result shapes of the runtime core (plan D5, D7). Nothing here touches the network.

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

/**
 * One request as the library hands it to a transport. The host is fixed by Credentials and is a
 * bare host name (no scheme, no path). Cookie and csrf are NOT in `headers`: the transport owns
 * them (D5 verified fact 5). `idempotent` is true only for GET.
 */
export interface HttpRequest {
  readonly method: HttpMethod;
  readonly host: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Serialized JSON text, absent for GET. Never an array body built by the library. */
  readonly body?: string;
  readonly timeoutMs?: number;
  readonly idempotent: boolean;
}

/**
 * `status`, `headers` and `contentType` are optional because the alexa-remote2 bridge cannot see
 * them on a parsed body (T0.4 verdict). `body` is parsed JSON when the transport could parse it,
 * otherwise the raw text. `undefined` means an empty body.
 */
export interface HttpResponse {
  readonly status?: number;
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: unknown;
  readonly contentType?: string;
}

export interface HttpTransport {
  request(req: HttpRequest): Promise<HttpResponse>;
}

/** Opaque session values. Never logged, never copied into an error. */
export interface Credentials {
  host(): string;
  cookie(): string;
  csrf(): string;
  /** The identity the transport applies unless a profile overrides it. */
  baseUserAgent?(): string;
  /** Session locale for Accept-Language, when known. */
  locale?(): string | undefined;
  /** Device time zone id for x-amzn-TimezoneId, when known. */
  timezoneId?(): string | undefined;
}

// Closed set from D7. T3.5 fills classification; the runtime only produces `shape`,
// `graphqlErrors` and `transport` itself.
export const LIB_ERROR_KINDS = [
  "auth",
  "retired",
  "ambiguousForbidden",
  "rateLimited",
  "shape",
  "graphqlErrors",
  "transport",
  "captcha",
] as const;
export type LibErrorKind = (typeof LIB_ERROR_KINDS)[number];

export interface GraphqlErrorItem {
  readonly message: string;
  readonly code?: string;
  readonly path?: readonly (string | number)[];
}

export interface ValidationIssue {
  readonly path: readonly (string | number)[];
  readonly code: string;
}

/** Plain data, no class, no secrets: safe to log. */
export interface LibError {
  readonly kind: LibErrorKind;
  readonly message: string;
  readonly operation?: string;
  readonly status?: number;
  readonly graphqlErrors?: readonly GraphqlErrorItem[];
  /** Validator issues: paths and codes only, never values. */
  readonly issues?: readonly ValidationIssue[];
}

export type ApiResult<T> =
  | { readonly status: "ok"; readonly data: T }
  | { readonly status: "error"; readonly error: LibError };

export interface OperationRef {
  readonly protocol: "graphql" | "rest";
  /** GraphQL operation name or REST operation id. */
  readonly id: string;
  readonly write: boolean;
}

/** D7 hook. Return null when the response is not a failure at the HTTP or body class level. */
export type ClassifyFn = (response: HttpResponse, operation: OperationRef) => LibError | null;

export const ok = <T>(data: T): ApiResult<T> => ({ status: "ok", data });
export const fail = (error: LibError): ApiResult<never> => ({ status: "error", error });
