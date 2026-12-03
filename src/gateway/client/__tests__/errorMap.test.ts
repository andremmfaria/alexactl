import { expect, test } from "@jest/globals";
import type { LibError, LibErrorKind } from "@andremmfaria/alexa-client";
import {
  AlexaError,
  AmbiguousForbiddenError,
  AuthExpiredError,
  EndpointRetiredError,
  RateLimitedError,
} from "../../../utils/errors.js";
import { AUTH_HINT, ErrorCode } from "../../../utils/types.js";
import { mapClientError } from "../errorMap.js";

const lib = (kind: LibErrorKind, extra: Partial<LibError> = {}): LibError => ({
  kind,
  message: `lib ${kind}`,
  ...extra,
});
const EP = "/api/x";

test("auth maps to AuthExpiredError with the unchanged hint and exit code 2", () => {
  const err = mapClientError(lib("auth", { status: 401 }), EP);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect(err.message).toBe(AUTH_HINT);
  expect(err.hint).toBe('Run "alexactl login".');
  expect(err.code).toBe(ErrorCode.AuthExpired);
  expect(err.exitCode).toBe(2);
});

test("retired maps to EndpointRetiredError, exit code 3, with the endpoint and status", () => {
  const err = mapClientError(lib("retired", { status: 404 }), EP);
  expect(err).toBeInstanceOf(EndpointRetiredError);
  expect(err.message).toBe(new EndpointRetiredError(EP, 404).message);
  expect(err.hint).toBe(new EndpointRetiredError(EP, 404).hint);
  expect(err.exitCode).toBe(3);
  expect((err as EndpointRetiredError).endpoint).toBe(EP);
});

test("ambiguousForbidden maps to AmbiguousForbiddenError, exit code 3, never AuthExpired", () => {
  const status403 = mapClientError(lib("ambiguousForbidden", { status: 403 }), EP);
  expect(status403).toBeInstanceOf(AmbiguousForbiddenError);
  expect(status403).not.toBeInstanceOf(AuthExpiredError);
  expect(status403.message).toBe(new AmbiguousForbiddenError(EP, "HTTP 403").message);
  expect(status403.hint).toBe(new AmbiguousForbiddenError(EP, "HTTP 403").hint);
  expect(status403.exitCode).toBe(3);
  const html = mapClientError(lib("ambiguousForbidden"), EP);
  expect(html.message).toBe(
    new AmbiguousForbiddenError(EP, "HTML body where JSON was expected").message,
  );
});

test("captcha maps to AmbiguousForbiddenError (a block page is never a session verdict)", () => {
  const err = mapClientError(lib("captcha"), EP);
  expect(err).toBeInstanceOf(AmbiguousForbiddenError);
  expect(err.message).toContain("captcha page");
  expect(err.exitCode).toBe(3);
});

test("rateLimited maps to RateLimitedError, exit code 4", () => {
  const err = mapClientError(lib("rateLimited"), EP);
  expect(err).toBeInstanceOf(RateLimitedError);
  expect(err.message).toBe(new RateLimitedError().message);
  expect(err.hint).toBe("Wait a while and retry.");
  expect(err.exitCode).toBe(4);
});

test.each(["shape", "transport", "graphqlErrors"] as const)(
  "%s maps to a bare AlexaError (exit code 1), as the golden table expects",
  (kind) => {
    const err = mapClientError(lib(kind), EP);
    expect(err.constructor).toBe(AlexaError);
    expect(err.message).toBe(`lib ${kind}`);
    expect(err.exitCode).toBe(1);
  },
);

test("every library kind has a mapping", () => {
  const kinds: LibErrorKind[] = [
    "auth",
    "retired",
    "ambiguousForbidden",
    "rateLimited",
    "shape",
    "graphqlErrors",
    "transport",
    "captcha",
  ];
  for (const kind of kinds) expect(mapClientError(lib(kind), EP)).toBeInstanceOf(AlexaError);
});

test("the library error is kept as the cause and carries no secrets", () => {
  const source = lib("auth", { status: 401, operation: "Op" });
  const err = mapClientError(source, EP);
  expect(err.cause).toBe(source);
  expect(JSON.stringify(err.cause)).not.toMatch(/cookie|csrf/i);
});
