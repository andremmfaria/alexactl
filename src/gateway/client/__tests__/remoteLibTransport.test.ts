import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@jest/globals";
import { Runtime, type HttpRequest, type OperationRef } from "@andremmfaria/alexa-client";
import {
  RemoteLibTransport,
  remoteCredentials,
  type RemoteHttpLike,
} from "../remoteLibTransport.js";

type Call = {
  noCheck: unknown;
  path: string;
  flags: Record<string, unknown>;
};

// Recording fake of alexa-remote2 httpsGet in its 4 argument form (T0.4 httpsget-spike.cjs:
// httpsGet(noCheck, path, callback, flags), the callback gets (err, parsed) and nothing else).
function fakeRemote(reply: { err?: unknown; result?: unknown } = { result: { ok: 1 } }) {
  const calls: Call[] = [];
  const remote: RemoteHttpLike = {
    cookieData: { localCookie: "session=abc", csrf: "tok123" },
    httpsGet(noCheck, path, callback, flags) {
      calls.push({ noCheck, path, flags: flags });
      callback(reply.err, reply.result);
    },
  };
  return { remote, calls };
}

const HOST = "alexa.amazon.co.uk";
const creds = (remote: RemoteHttpLike) =>
  remoteCredentials(remote, { host: HOST, userAgent: "UA Agent/alexactl" });
const req = (over: Partial<HttpRequest> = {}): HttpRequest => ({
  method: "GET",
  host: HOST,
  path: "/api/x",
  headers: { Accept: "application/json" },
  idempotent: true,
  ...over,
});
const OP: OperationRef = { protocol: "graphql", id: "Probe", write: false };

test("a GET reaches httpsGet in the 4 argument form with isRetry and a fresh flags object", async () => {
  const { remote, calls } = fakeRemote();
  const t = new RemoteLibTransport(remote, creds(remote));
  const res = await t.request(req({ timeoutMs: 1234, headers: { "x-amzn-RequestId": "r-1" } }));
  expect(res.body).toEqual({ ok: 1 });
  expect(calls).toHaveLength(1);
  const [call] = calls;
  expect(call.noCheck).toBe(true);
  expect(call.path).toBe("/api/x");
  expect(call.flags).toEqual({
    method: "GET",
    isRetry: true,
    timeout: 1234,
    headers: { "x-amzn-RequestId": "r-1" },
  });
  expect(call.flags).not.toHaveProperty("data");
  expect(call.flags).not.toHaveProperty("cleanHeader");
});

test("a POST carries the body and isRetry, and idempotent never changes isRetry", async () => {
  const { remote, calls } = fakeRemote();
  const t = new RemoteLibTransport(remote, creds(remote));
  await t.request(req({ method: "POST", body: '{"a":1}', idempotent: false }));
  await t.request(req({ method: "DELETE", idempotent: false }));
  expect(calls[0].flags).toMatchObject({ method: "POST", data: '{"a":1}', isRetry: true });
  expect(calls[1].flags).toMatchObject({ method: "DELETE", isRetry: true });
});

test("every call gets its own flags and headers objects", async () => {
  const { remote, calls } = fakeRemote();
  const t = new RemoteLibTransport(remote, creds(remote));
  const shared = { Accept: "application/json" };
  await t.request(req({ headers: shared }));
  await t.request(req({ headers: shared }));
  expect(calls[0].flags).not.toBe(calls[1].flags);
  expect(calls[0].flags["headers"]).not.toBe(calls[1].flags["headers"]);
  expect(calls[0].flags["headers"]).not.toBe(shared);
  // alexa-remote2 writes isRetry into the object it is given (T0.4 test 8): the caller's headers
  // object must stay untouched.
  expect(shared).toEqual({ Accept: "application/json" });
});

test("Cookie and csrf set by a caller are stripped, in any letter case", async () => {
  const { remote, calls } = fakeRemote();
  const t = new RemoteLibTransport(remote, creds(remote));
  await t.request(
    req({
      headers: {
        Cookie: "evil=1",
        csrf: "zzz",
        CSRF: "y",
        cookie: "c=d",
        Accept: "application/json",
      },
    }),
  );
  const headers = calls[0].flags["headers"] as Record<string, string>;
  expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain("cookie");
  expect(Object.keys(headers).map((k) => k.toLowerCase())).not.toContain("csrf");
  expect(headers).toEqual({ Accept: "application/json" });
});

test("the user agent key is normalised to exactly User-Agent", async () => {
  const { remote, calls } = fakeRemote();
  const t = new RemoteLibTransport(remote, creds(remote));
  await t.request(req({ headers: { "user-agent": "lower" } }));
  await t.request(req({ headers: { "USER-AGENT": "upper" } }));
  expect(calls[0].flags["headers"]).toEqual({ "User-Agent": "lower" });
  expect(calls[1].flags["headers"]).toEqual({ "User-Agent": "upper" });
});

test("a request without a user agent leaves it to alexa-remote2 (P0)", async () => {
  const { remote, calls } = fakeRemote();
  await new RemoteLibTransport(remote, creds(remote)).request(req());
  expect(calls[0].flags["headers"]).not.toHaveProperty("User-Agent");
});

test("a path with whitespace or %t is refused before anything is sent", async () => {
  const { remote, calls } = fakeRemote();
  const t = new RemoteLibTransport(remote, creds(remote));
  await expect(t.request(req({ path: "/api/a b" }))).rejects.toThrow();
  await expect(t.request(req({ path: "/api/a\nb" }))).rejects.toThrow();
  await expect(t.request(req({ path: "/api/a?_=%t" }))).rejects.toThrow();
  expect(calls).toHaveLength(0);
});

test("a host other than the credentials host is refused", async () => {
  const { remote, calls } = fakeRemote();
  const t = new RemoteLibTransport(remote, creds(remote));
  await expect(t.request(req({ host: "evil.example.com" }))).rejects.toThrow();
  expect(calls).toHaveLength(0);
});

test("callback errors become a status-less response with the message and raw body", async () => {
  const unauthorized = fakeRemote({ err: new Error("401 Unauthorized") });
  const r1 = await new RemoteLibTransport(unauthorized.remote, creds(unauthorized.remote)).request(
    req(),
  );
  expect(r1).toMatchObject({ message: "401 Unauthorized" });
  expect(r1.status).toBeUndefined();

  const html = fakeRemote({ err: new Error("no JSON"), result: "<html>blocked</html>" });
  const r2 = await new RemoteLibTransport(html.remote, creds(html.remote)).request(req());
  expect(r2).toMatchObject({ message: "no JSON", body: "<html>blocked</html>" });

  const text = fakeRemote({ err: "plain string error" });
  const r3 = await new RemoteLibTransport(text.remote, creds(text.remote)).request(req());
  expect(r3).toMatchObject({ message: "plain string error" });
});

test("credentials come from cookieData, then the instance, and are not invented", () => {
  const { remote } = fakeRemote();
  const c = creds(remote);
  expect(c.host()).toBe(HOST);
  expect(c.cookie()).toBe("session=abc");
  expect(c.csrf()).toBe("tok123");
  expect(c.baseUserAgent?.()).toBe("UA Agent/alexactl");
  // alexa-remote2 mutates cookieData in place on a refresh: the next read sees it.
  remote.cookieData!.csrf = "fresh";
  expect(c.csrf()).toBe("fresh");
  const bare: RemoteHttpLike = { cookieData: null, httpsGet: () => undefined };
  expect(creds(bare).cookie()).toBe("");
  expect(creds(bare).csrf()).toBe("");
  const live: RemoteHttpLike = { httpsGet: () => undefined, cookie: "c=1", csrf: "live" };
  expect(creds(live).cookie()).toBe("c=1");
  expect(creds(live).csrf()).toBe("live");
});

test("through the library runtime: exactly one httpsGet per call, no Cookie or csrf from the library", async () => {
  const { remote, calls } = fakeRemote({ result: { data: { ok: true } } });
  const runtime = new Runtime({
    transport: new RemoteLibTransport(remote, creds(remote)),
    credentials: creds(remote),
    newRequestId: () => "req-1",
    timeoutMs: 30000,
  });
  const out = await runtime.send({
    op: OP,
    method: "POST",
    path: "/nexus/v1/graphql",
    scope: "all",
    body: { query: "query Probe { a }", variables: {} },
  });
  expect(out.status).toBe("ok");
  expect(calls).toHaveLength(1);
  expect(calls[0].noCheck).toBe(true);
  expect(calls[0].flags).toMatchObject({ isRetry: true, timeout: 30000 });
  const headers = calls[0].flags["headers"] as Record<string, string>;
  expect(headers["x-amzn-RequestId"]).toBe("req-1");
  const lower = Object.keys(headers).map((k) => k.toLowerCase());
  expect(lower).not.toContain("cookie");
  expect(lower).not.toContain("csrf");
});

test("the bridge files do not import alexa-remote2 or log credentials", () => {
  const dir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  for (const f of ["remoteLibTransport.ts", "errorMap.ts"]) {
    const text = readFileSync(resolve(dir, f), "utf8");
    expect(text).not.toMatch(/from\s+["']alexa-remote2/);
    expect(text).not.toMatch(/logger|console\./);
  }
});
