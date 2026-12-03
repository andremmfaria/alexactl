import {
  type ClassifyInput,
  type Credentials,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from "@andremmfaria/alexa-client";
import { errorMessage } from "../../utils/errors.js";
import type { Session } from "../../session/sessionStore.js";

// Structural view of the alexa-remote2 instance for the library bridge. This file never imports
// alexa-remote2 itself: remoteLib.ts stays its only importer and hands the instance in.
// httpsGet is the 4 argument form (T0.4 httpsget-spike.cjs, alexa-remote.js httpsGet(noCheck,
// path, callback, flags)); the callback gets (err, parsed) and never the status or headers.
export interface RemoteHttpLike {
  cookieData?: Session | null;
  // Fallbacks for an instance whose cookieData is still null (no refresh has run yet).
  cookie?: string;
  csrf?: string;
  httpsGet(
    noCheck: boolean,
    path: string,
    callback: (err: unknown, result: unknown) => void,
    flags: Record<string, unknown>,
  ): void;
}

export interface RemoteCredentialOptions {
  // Bare API host, for example alexa.amazon.co.uk.
  host: string;
  // The identity the transport applies unless a profile overrides it.
  userAgent?: string;
}

// Credentials over remote.cookieData, which alexa-remote2 mutates in place on a refresh, so every
// read is current. Values are never logged or copied anywhere.
export function remoteCredentials(
  remote: RemoteHttpLike,
  options: RemoteCredentialOptions,
): Credentials {
  return {
    host: () => options.host,
    cookie: () =>
      remote.cookieData?.localCookie || remote.cookieData?.cookie || remote.cookie || "",
    csrf: () => remote.cookieData?.csrf || remote.csrf || "",
    ...(options.userAgent === undefined
      ? {}
      : { baseUserAgent: () => options.userAgent as string }),
  };
}

// alexa-remote2 strips every space and newline from a path and replaces %t with a timestamp
// (D5 verified fact 5). The library must not rely on either, so the bridge refuses them.
const PATH_UNSAFE = /\s|%t/;

// The library's own sanitizeHeaders also drops x-amzn-RequestId (the runtime sets that one after
// sanitising), so the bridge keeps its own filter: only Cookie and csrf are removed.
function bridgeHeaders(headers: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(headers)) {
    const lower = name.toLowerCase();
    if (lower === "cookie" || lower === "csrf") continue;
    out[lower === "user-agent" ? "User-Agent" : name] = value;
  }
  return out;
}

// HttpTransport over remote.httpsGet. Per request:
// - noCheck true: skips the hidden GET /api/customer-status that isRetry does not stop (T0.4
//   test 7), so one library request is one wire request. Freshness stays with the library timer.
// - isRetry true on every request, GET included, so alexa-remote2 never replays on a 503 or a
//   throttle body (T0.4 test 6, D5 fact 3).
// - Cookie and csrf are stripped from library headers (alexa-remote2 would let them override its
//   own, T0.4 test 2) and the user agent key is folded to exactly "User-Agent" (T0.4 test 1c).
// - fresh flags and headers objects each call: alexa-remote2 writes into the flags it is given
//   (T0.4 test 8).
// Failures are not thrown: the callback error text and any raw body are returned status-less so
// the library classifier (D7) sees them. Only a refused request (bad host or path) throws.
export class RemoteLibTransport implements HttpTransport {
  constructor(
    private readonly remote: RemoteHttpLike,
    private readonly credentials: Credentials,
  ) {}

  request(req: HttpRequest): Promise<HttpResponse> {
    if (req.host !== this.credentials.host()) {
      return Promise.reject(new Error("request host does not match the session host"));
    }
    if (PATH_UNSAFE.test(req.path)) {
      return Promise.reject(new Error("request path contains whitespace or %t"));
    }
    const flags: Record<string, unknown> = {
      method: req.method,
      isRetry: true,
      headers: bridgeHeaders(req.headers),
      ...(req.body === undefined ? {} : { data: req.body }),
      ...(req.timeoutMs === undefined ? {} : { timeout: req.timeoutMs }),
    };
    return new Promise<HttpResponse>((resolve) => {
      this.remote.httpsGet(
        true,
        req.path,
        (err, result) => {
          if (err) {
            const failure: ClassifyInput = {
              message: errorMessage(err),
              ...(result === undefined || result === null ? {} : { body: result }),
            };
            resolve(failure);
            return;
          }
          resolve(result === undefined || result === null ? {} : { body: result });
        },
        flags,
      );
    });
  }
}
