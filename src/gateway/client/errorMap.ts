import type { LibError } from "@andremmfaria/alexa-client";
import {
  AlexaError,
  AmbiguousForbiddenError,
  AuthExpiredError,
  EndpointRetiredError,
  RateLimitedError,
} from "../../utils/errors.js";
import { AUTH_HINT } from "../../utils/types.js";

// Library ClientError (a LibError, D7) to the existing alexactl classes, so exit codes, hints and
// the doctor --online classification stay as they are. The table is pinned by the golden table
// test (src/gateway/__tests__/classifyGolden.test.ts): shape, transport and graphqlErrors have no
// class of their own and stay a bare AlexaError. captcha has none either; it becomes
// AmbiguousForbiddenError because the old status-less path treated any HTML page that way and
// that class is never read as an expired session and never retried. The LibError is kept as the
// cause: it is plain data without cookies, csrf values or body text.
export function mapClientError(error: LibError, endpoint: string): AlexaError {
  switch (error.kind) {
    case "auth":
      return new AuthExpiredError(AUTH_HINT, error);
    case "retired":
      return new EndpointRetiredError(endpoint, error.status ?? 404, error);
    case "ambiguousForbidden":
      return new AmbiguousForbiddenError(
        endpoint,
        error.status === 403 ? "HTTP 403" : "HTML body where JSON was expected",
        error,
      );
    case "captcha":
      return new AmbiguousForbiddenError(endpoint, "captcha page", error);
    case "rateLimited":
      return new RateLimitedError(undefined, error);
    case "shape":
    case "transport":
    case "graphqlErrors":
      return new AlexaError(error.message, { cause: error });
  }
}
