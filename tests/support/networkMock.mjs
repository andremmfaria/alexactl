// Test-only preload for the end to end tests. Loaded with NODE_OPTIONS="--import <this file>" into
// the BUILT CLI child process. Never imported by production code and never shipped (it lives
// outside src and is not in package.json "files").
//
// What it does:
//   1. Replaces node:https and node:http request/get with an in-process Amazon mock that serves the
//      JSON fixtures in ./fixtures: hand-written scenarios (UNVERIFIED unless their _note says
//      the shape follows a recording) and, with ALEXACTL_E2E_FIXTURES=recorded, the redacted
//      real-account recordings in ./fixtures/recorded.
//   2. Blocks every other way out (raw sockets, TLS, DNS, HTTP/2). Any attempt to reach a host the
//      mock does not know is logged as a violation and kills the process with exit code 97, so a
//      test can neither pass nor hang on a real network call.
//   3. Appends one JSON line per request to the file named by ALEXACTL_E2E_LOG so the test can
//      assert what was (and was not) sent.
//
// Request kinds in the log: "auth" (alexa-cookie2 token refresh), "read", "write", "unmocked"
// (known host, unknown path: answered 404), "violation" (blocked).
import dns from "node:dns";
import fs from "node:fs";
import http from "node:http";
import http2 from "node:http2";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { PassThrough } from "node:stream";
import { EventEmitter } from "node:events";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { classifyDocument, operationName } from "./graphqlDocument.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const logFile = process.env["ALEXACTL_E2E_LOG"];

let requestCount = 0;
// A login loop (the library re-initialising forever) must fail the test, not fill the disk.
const MAX_REQUESTS = 150;

function log(entry) {
  if (!logFile) return;
  fs.appendFileSync(logFile, JSON.stringify(entry) + "\n");
}

function violation(what) {
  log({ kind: "violation", what });
  process.stderr.write(`ALEXACTL_E2E_NETWORK_GUARD: blocked ${what}\n`);
  process.exit(97);
}

// ---- block everything that is not the mocked request layer -----------------------------------
net.Socket.prototype.connect = function connect() {
  return violation("net.Socket.connect");
};
net.connect = net.createConnection = () => violation("net.connect");
tls.connect = () => violation("tls.connect");
http2.connect = () => violation("http2.connect");
for (const name of ["lookup", "resolve", "resolve4", "resolve6", "resolveAny"]) {
  dns[name] = () => violation(`dns.${name}`);
  if (dns.promises) dns.promises[name] = () => violation(`dns.promises.${name}`);
}

// ---- fixtures ---------------------------------------------------------------------------------
// ALEXACTL_E2E_FIXTURES=recorded serves the redacted real-account recordings in
// fixtures/recorded where one exists, and the hand-written scenario fixture otherwise.
const useRecorded = process.env.ALEXACTL_E2E_FIXTURES === "recorded";
const fixture = (name) => {
  const recorded = path.join(here, "fixtures", "recorded", `${name}.json`);
  const file =
    useRecorded && fs.existsSync(recorded) ? recorded : path.join(here, "fixtures", `${name}.json`);
  return JSON.parse(fs.readFileSync(file, "utf8"));
};
const sentinels = fixture("sentinels");

// Devices are kept in memory so an applied rename is visible to the next read in the same process.
const devices = fixture("devices");

const KNOWN_HOSTS =
  /^(alexa|alexa-comms-mobile-service|www|api)\.amazon\.(com|co\.uk|ie)$|^api\.amazonalexa\.com$/;

function json(body, status = 200, headers = {}) {
  return {
    status,
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  };
}

function graphqlQuery(body) {
  try {
    return String(JSON.parse(body).query ?? "");
  } catch {
    return "";
  }
}

// Library read documents are answered from fixtures/library/<OperationName>.json (the _note key is
// dropped). The operation name comes from the parsed document, never from a regex on the raw text,
// and the name is checked against a strict pattern before it touches the file system.
function libraryFixture(query) {
  const name = operationName(query);
  if (name === null || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return null;
  const file = path.join(here, "fixtures", "library", `${name}.json`);
  if (!fs.existsSync(file)) return null;
  const body = JSON.parse(fs.readFileSync(file, "utf8"));
  delete body._note;
  return body;
}

function route(method, host, urlPath, body) {
  const p = urlPath.split("?")[0];
  // alexa-cookie2 token refresh (what every alexactl start does with a stored session).
  if (method === "POST" && host.startsWith("api.") && p === "/auth/token") {
    return { kind: "auth", res: json({ access_token: sentinels.accessToken }) };
  }
  if (
    method === "PUT" &&
    host === "api.amazonalexa.com" &&
    p === "/v1/devices/@self/capabilities"
  ) {
    return { kind: "auth", res: { status: 204, headers: {}, body: "" } };
  }
  if (method === "POST" && host.startsWith("www.") && p === "/ap/exchangetoken/cookies") {
    const domain = `.${host.slice(4)}`;
    return {
      kind: "auth",
      res: json({
        response: {
          tokens: {
            cookies: {
              [domain]: [
                { Name: "session-id", Value: sentinels.mintedSessionId },
                { Name: "csrf", Value: sentinels.mintedCsrf },
              ],
            },
          },
        },
      }),
    };
  }
  if (!/^alexa(-comms-mobile-service)?\./.test(host)) return null;

  if (method === "GET") {
    if (host.startsWith("alexa-comms-mobile-service.") && p === "/accounts") {
      return { kind: "read", res: json([]) };
    }
    if (p === "/api/language" || p === "/spa/index.html") return { kind: "read", res: json({}) };
    if (p === "/api/customer-status") return { kind: "read", res: json(fixture("customerStatus")) };
    if (p === "/api/endpoints") return { kind: "read", res: json(fixture("endpoints")) };
    if (p === "/api/devices-v2/device") return { kind: "read", res: json(devices) };
    if (p === "/api/behaviors/v2/automations")
      return { kind: "read", res: json(fixture("routines")) };
    if (p === "/api/users/me") return { kind: "read", res: json(fixture("usersMe")) };
    if (p === "/api/device-preferences")
      return { kind: "read", res: json({ devicePreferences: [] }) };
    if (p === "/api/wake-word") return { kind: "read", res: json({ wakeWords: [] }) };
    if (p === "/api/bluetooth") return { kind: "read", res: json({ bluetoothStates: [] }) };
    if (p === "/api/notifications") return { kind: "read", res: json({ notifications: [] }) };
    if (p === "/api/phoenix/group") return { kind: "read", res: json([]) };
  }

  if (method === "POST" && p === "/nexus/v1/graphql") {
    const query = graphqlQuery(body);
    // Fail closed: a mutation, a subscription or text that does not parse is never a read.
    if (classifyDocument(query) !== "read") {
      return { kind: "write", res: json({ data: {} }) };
    }
    const libraryBody = libraryFixture(query);
    if (libraryBody !== null) return { kind: "read", res: json(libraryBody) };
    if (query.includes("listDeviceGroups")) {
      return { kind: "read", res: json(fixture("groups")) };
    }
    if (query.includes("endpoints")) {
      return { kind: "read", res: json(fixture("endpointsGraphql")) };
    }
  }

  const rename = /^\/api\/devices-v2\/device\/([^/]+)$/.exec(p);
  if (method === "PUT" && rename) {
    const data = JSON.parse(body);
    const device = devices.devices.find((d) => d.serialNumber === decodeURIComponent(rename[1]));
    if (device) device.accountName = data.accountName;
    return { kind: "write", res: json({}) };
  }
  // Deregistration of an Echo or app device (alexa-remote2 deleteDevice). UNVERIFIED answer shape.
  const deregister = /^\/api\/devices\/device\/([^/]+)$/.exec(p);
  if (method === "DELETE" && deregister) {
    const serial = decodeURIComponent(deregister[1]);
    devices.devices = devices.devices.filter((d) => d.serialNumber !== serial);
    return { kind: "write", res: json({}) };
  }
  return null;
}

// ---- request replacement ------------------------------------------------------------------------
class MockRequest extends EventEmitter {
  constructor(opts, callback) {
    super();
    this.opts = opts;
    this.chunks = [];
    if (callback) this.once("response", callback);
  }
  setTimeout() {
    return this;
  }
  setHeader() {}
  write(chunk) {
    this.chunks.push(Buffer.from(chunk));
    return true;
  }
  destroy() {}
  end(chunk) {
    if (chunk) this.write(chunk);
    setImmediate(() => this.respond());
  }
  respond() {
    const { opts } = this;
    const method = (opts.method ?? "GET").toUpperCase();
    const host = String(opts.hostname ?? opts.host ?? "").replace(/:\d+$/, "");
    const urlPath = opts.path ?? "/";
    const body = Buffer.concat(this.chunks).toString("utf8");
    if (++requestCount > MAX_REQUESTS)
      violation(`more than ${MAX_REQUESTS} requests (request loop)`);
    if (!KNOWN_HOSTS.test(host)) violation(`request to unmocked host ${host}`);
    const matched = route(method, host, urlPath, body);
    const entry = { method, host, path: urlPath, kind: matched ? matched.kind : "unmocked" };
    // Bodies are logged for writes and graphql only; auth bodies carry the fake refresh token.
    if (entry.kind === "write" || urlPath.startsWith("/nexus/")) entry.body = body;
    log(entry);
    const res = new PassThrough();
    const reply = matched
      ? matched.res
      : json({ message: `not mocked: ${method} ${host}${urlPath}` }, 404);
    res.statusCode = reply.status;
    res.headers = reply.headers;
    this.emit("response", res);
    res.end(reply.body);
  }
}

function normalise(args) {
  let [first, second, third] = args;
  if (typeof first === "string" || first instanceof URL) {
    const url = new URL(first);
    const base = { hostname: url.hostname, path: url.pathname + url.search };
    return typeof second === "function" ? [base, second] : [{ ...base, ...second }, third];
  }
  return [first ?? {}, second];
}

function mockRequest(...args) {
  const [opts, callback] = normalise(args);
  return new MockRequest(opts, callback);
}
function mockGet(...args) {
  const req = mockRequest(...args);
  req.end();
  return req;
}

for (const mod of [https, http]) {
  mod.request = mockRequest;
  mod.get = mockGet;
}
