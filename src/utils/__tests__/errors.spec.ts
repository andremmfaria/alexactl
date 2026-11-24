import { expect, test } from "@jest/globals";
import {
  AlexaError,
  AmbiguousForbiddenError,
  AuthExpiredError,
  ConfigError,
  EndpointRetiredError,
  RateLimitedError,
  ResponseShapeError,
  UsageError,
  VerificationFailedError,
  classifyHttpFailure,
  looksLikeHtml,
} from "../errors.js";
import { ErrorCode } from "../types.js";

test("every error class extends AlexaError with its own code and exit code", () => {
  const cases: Array<[AlexaError, ErrorCode]> = [
    [new AuthExpiredError(), ErrorCode.AuthExpired],
    [new EndpointRetiredError("/api/x", 403), ErrorCode.EndpointRetired],
    [new RateLimitedError(1000), ErrorCode.RateLimited],
    [new ResponseShapeError("getDevices", "bad"), ErrorCode.ResponseShape],
    [
      new VerificationFailedError("deleteGroup", "g1 absent", "present"),
      ErrorCode.VerificationFailed,
    ],
    [new ConfigError("bad"), ErrorCode.Config],
    [new UsageError("bad"), ErrorCode.Usage],
  ];
  for (const [err, code] of cases) {
    expect(err).toBeInstanceOf(AlexaError);
    expect(err.code).toBe(code);
    expect(err.exitCode).toBeGreaterThan(1);
  }
  expect(new Set(cases.map(([e]) => e.exitCode)).size).toBe(cases.length);
});

test("AuthExpiredError defaults to the login hint", () => {
  expect(new AuthExpiredError().message).toMatch(/alexactl login/);
});

test("error name and cause are preserved", () => {
  const cause = new Error("root");
  const err = new AlexaError("outer", { cause });
  expect(err.name).toBe("AlexaError");
  expect(err.cause).toBe(cause);
  expect(new RateLimitedError(500).retryAfterMs).toBe(500);
});

test("classifyHttpFailure maps 401 to AuthExpiredError", () => {
  expect(classifyHttpFailure(401, "application/json", "/api/x")).toBeInstanceOf(AuthExpiredError);
});

test("classifyHttpFailure maps 429 to RateLimitedError", () => {
  expect(classifyHttpFailure(429, undefined, "/api/x")).toBeInstanceOf(RateLimitedError);
});

test("classifyHttpFailure maps a 404 with an HTML body to EndpointRetiredError", () => {
  expect(classifyHttpFailure(404, "text/html", "/api/x")).toBeInstanceOf(EndpointRetiredError);
  expect(classifyHttpFailure(404, undefined, "/api/x", undefined, "<html></html>")).toBeInstanceOf(
    EndpointRetiredError,
  );
});

test("classifyHttpFailure reports a 403 with an HTML body as ambiguous, not retired or auth", () => {
  const err = classifyHttpFailure(403, "text/html; charset=utf-8", "/api/phoenix/state");
  expect(err).toBeInstanceOf(AmbiguousForbiddenError);
  expect(err).not.toBeInstanceOf(AuthExpiredError);
  expect(err).not.toBeInstanceOf(EndpointRetiredError);
  expect(err.message).toMatch(/expired session/);
  expect(err.message).toMatch(/retired endpoint/);
  expect(err.hint).toMatch(/login check/);
  expect(err.hint).toMatch(/outcome is unknown/);
});

test("classifyHttpFailure treats a 403 JSON body mentioning csrf or cookie as ambiguous", () => {
  expect(
    classifyHttpFailure(403, "application/json", "/api/x", undefined, '{"message":"Invalid CSRF"}'),
  ).toBeInstanceOf(AmbiguousForbiddenError);
});

test("looksLikeHtml only matches HTML documents", () => {
  expect(looksLikeHtml("  <!DOCTYPE html><html>")).toBe(true);
  expect(looksLikeHtml("<html><body>x")).toBe(true);
  expect(looksLikeHtml('{"a":"<html>"}')).toBe(false);
  expect(looksLikeHtml({})).toBe(false);
});

test("classifyHttpFailure does not blame the session for a bare 403", () => {
  const err = classifyHttpFailure(403, "application/json", "/api/x", undefined, "{}");
  expect(err).not.toBeInstanceOf(AuthExpiredError);
  expect(err.code).toBe(ErrorCode.Unknown);
});
