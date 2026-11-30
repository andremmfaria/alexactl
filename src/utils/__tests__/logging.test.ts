import { expect, test } from "@jest/globals";
import { Writable } from "node:stream";
import { createLogger, redactText } from "../logging.js";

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

test("logger redacts refresh_token, access_token and Set-Cookie fields", () => {
  const { lines, stream } = capture();
  createLogger({ level: "info", stream }).info(
    {
      refresh_token: "RT-SECRET",
      body: { access_token: "AT-SECRET" },
      headers: { "set-cookie": ["SC-SECRET"], "Set-Cookie": "SC2-SECRET" },
    },
    "x",
  );
  const out = lines.join("");
  for (const secret of ["RT-SECRET", "AT-SECRET", "SC-SECRET", "SC2-SECRET"]) {
    expect(out).not.toContain(secret);
  }
});

test("redactText masks Atna and Atnr tokens, token fields and Set-Cookie lines", () => {
  const text = [
    "failed with Atna|AAA111 and Atnr|BBB222.",
    'body {"refresh_token":"RT-SECRET","access_token":"AT-SECRET"}',
    "query refresh_token=RT2-SECRET&x=1",
    "Set-Cookie: session-id=SC-SECRET; Path=/",
  ].join("\n");
  const out = redactText(text);
  for (const secret of ["AAA111", "BBB222", "RT-SECRET", "AT-SECRET", "RT2-SECRET", "SC-SECRET"]) {
    expect(out).not.toContain(secret);
  }
  expect(out).toContain("x=1");
});

test("redactText leaves ordinary messages untouched", () => {
  expect(redactText("No session; run alexactl login")).toBe("No session; run alexactl login");
});
