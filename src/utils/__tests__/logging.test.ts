import { expect, test } from "@jest/globals";
import { Writable } from "node:stream";
import { createLogger } from "../logging.js";

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(chunk.toString("utf8"));
      cb();
    },
  });
  return { lines, stream };
}

test("logger redacts cookie, csrf, refresh token and nested session secrets", () => {
  const { lines, stream } = capture();
  const logger = createLogger({ level: "info", stream });
  logger.info(
    {
      cookie: "COOKIE-SECRET",
      csrf: "CSRF-SECRET",
      refreshToken: "REFRESH-SECRET",
      session: { localCookie: "LOCAL-SECRET", macDms: { adp_token: "ADP-SECRET" } },
      headers: { cookie: "HDR-COOKIE", authorization: "Bearer HDR-AUTH" },
      req: { headers: { cookie: "NESTED-COOKIE" } },
    },
    "hello",
  );
  const out = lines.join("");
  for (const secret of [
    "COOKIE-SECRET",
    "CSRF-SECRET",
    "REFRESH-SECRET",
    "LOCAL-SECRET",
    "ADP-SECRET",
    "HDR-COOKIE",
    "HDR-AUTH",
    "NESTED-COOKIE",
  ]) {
    expect(out).not.toContain(secret);
  }
  expect(out).toContain("[REDACTED]");
  expect(out).toContain("hello");
});

test("logger redacts the session key env var and the envelope key id", () => {
  const { lines, stream } = capture();
  createLogger({ level: "info", stream }).info(
    {
      ALEXACTL_SESSION_KEY: "KEY-SECRET",
      env: { ALEXACTL_SESSION_KEY: "NESTED-KEY-SECRET" },
      envelope: { kid: "KID-SECRET" },
      kid: "TOP-KID-SECRET",
    },
    "x",
  );
  const out = lines.join("");
  for (const secret of ["KEY-SECRET", "NESTED-KEY-SECRET", "KID-SECRET", "TOP-KID-SECRET"]) {
    expect(out).not.toContain(secret);
  }
});

test("logger keeps non-secret fields", () => {
  const { lines, stream } = capture();
  createLogger({ level: "info", stream }).info({ op: "listDevices" }, "x");
  expect(lines.join("")).toContain("listDevices");
});

test("logger honours the level", () => {
  const { lines, stream } = capture();
  const logger = createLogger({ level: "warn", stream });
  logger.info("quiet");
  logger.warn("loud");
  const out = lines.join("");
  expect(out).not.toContain("quiet");
  expect(out).toContain("loud");
});
