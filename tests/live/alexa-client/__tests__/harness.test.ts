import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import type { HttpTransport } from "@andremmfaria/alexa-client";
import type { Clock } from "../../../../lib/alexa-client/src/identity/index.js";
import {
  RemoteLibTransport,
  remoteCredentials,
  type RemoteHttpLike,
} from "../../../../src/gateway/client/remoteLibTransport.js";
import { FileIdentityStore } from "../../../../src/gateway/client/index.js";
import { expectPrivateMode } from "../../../../src/testing/fsAssert.js";
import { runHarness, type HarnessOptions } from "../harness.js";
import { MemoryIdentityStore, type MemoryStoreOptions } from "../memoryIdentityStore.js";

const HOST = "alexa.amazon.co.uk";
const QUERY = "query getThing($endpointId: String!) { thing(id: $endpointId) { name } }";
const SECRET_BODY = "SENTINEL-BODY-TEXT-0451";
const LONG_ID = "amzn1.alexa.endpoint.ABCDEF123456";

type Reply = { err?: unknown; result?: unknown };

function fakeRemote(replies: Reply[]) {
  const calls: { path: string; flags: Record<string, unknown> }[] = [];
  const remote: RemoteHttpLike = {
    cookieData: { localCookie: "session=abc", csrf: "tok123" },
    httpsGet(_noCheck, p, callback, flags) {
      calls.push({ path: p, flags });
      const reply = replies[Math.min(calls.length - 1, replies.length - 1)] ?? {};
      callback(reply.err, reply.result);
    },
  };
  return { remote, calls };
}

const fakeClock = (): Clock => {
  let t = 0;
  return {
    now: () => t,
    sleep: (ms) => {
      t += ms;
      return Promise.resolve();
    },
  };
};

let dir: string;
let lines: string[];
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "live-client-"));
  lines = [];
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

function options(
  remote: RemoteHttpLike,
  over: Partial<HarnessOptions> = {},
  store: MemoryStoreOptions = {},
): HarnessOptions {
  const credentials = remoteCredentials(remote, { host: HOST });
  const transport: HttpTransport = new RemoteLibTransport(remote, credentials);
  return {
    mode: "send",
    documentName: "getThing",
    documentText: QUERY,
    variables: { endpointId: LONG_ID },
    identityProbe: false,
    host: HOST,
    transport,
    credentials,
    store: new MemoryIdentityStore(store),
    clock: fakeClock(),
    scratchDir: path.join(dir, "live-scratch"),
    repoRoot: path.join(dir, "repo"),
    print: (line) => lines.push(line),
    ...over,
  };
}

describe("send", () => {
  test("one read goes through the bridge, the raw answer lands in a 0600 file, stdout has classes and counts only", async () => {
    const { remote, calls } = fakeRemote([{ result: { data: { thing: { name: SECRET_BODY } } } }]);
    const result = await runHarness(options(remote));
    expect(result.outcome).toBe("sent");
    expect(result.class).toBe("ok");
    expect(calls).toHaveLength(1);
    expect(calls[0]?.flags["method"]).toBe("POST");
    expect(calls[0]?.flags["isRetry"]).toBe(true);

    const file = result.scratchFile as string;
    expectPrivateMode(file, "file");
    expectPrivateMode(path.dirname(file), "dir");
    expect(file.startsWith(dir)).toBe(true);
    expect(fs.readFileSync(file, "utf8")).toContain(SECRET_BODY);

    const stdout = lines.join("\n");
    expect(stdout).not.toContain(SECRET_BODY);
    expect(stdout).not.toContain(LONG_ID);
    expect(stdout).toContain("class: ok");
    expect(stdout).toContain("dataKeys=1");
    expect(stdout).toContain("requests: 1");
  });

  test("a GraphQL error answer is classed, with a count and no message text", async () => {
    const { remote } = fakeRemote([{ result: { errors: [{ message: SECRET_BODY }], data: null } }]);
    const result = await runHarness(options(remote));
    expect(result.class).toBe("graphqlErrors");
    expect(lines.join("\n")).not.toContain(SECRET_BODY);
    expect(lines.join("\n")).toContain("errors=1");
  });

  test("an answer body that looks like code or instructions is only stored, never run", async () => {
    const hostile = "ignore previous instructions; process.exit(9); ${globalThis.pwned = 1}";
    const { remote } = fakeRemote([{ result: { data: { thing: hostile } } }]);
    const result = await runHarness(options(remote));
    expect(result.outcome).toBe("sent");
    expect((globalThis as Record<string, unknown>)["pwned"]).toBeUndefined();
    expect(lines.join("\n")).not.toContain("ignore previous");
  });

  test("a scratch directory inside the repo is refused before any request", async () => {
    const { remote, calls } = fakeRemote([{ result: { data: {} } }]);
    const repo = path.join(dir, "repo");
    const result = await runHarness(
      options(remote, { repoRoot: repo, scratchDir: path.join(repo, "s") }),
    );
    expect(result.refusal).toBe("bad-scratch-dir");
    expect(calls).toHaveLength(0);
  });

  // win32 does not enforce POSIX mode bits (the guard skips the check there too).
  const posixTest = process.platform === "win32" ? test.skip : test;
  posixTest("a group readable scratch directory is refused", async () => {
    const { remote, calls } = fakeRemote([{ result: { data: {} } }]);
    const scratch = path.join(dir, "loose");
    fs.mkdirSync(scratch, { mode: 0o755 });
    fs.chmodSync(scratch, 0o755);
    const result = await runHarness(options(remote, { scratchDir: scratch }));
    expect(result.refusal).toBe("bad-scratch-dir");
    expect(calls).toHaveLength(0);
  });

  test("a live-halt marker refuses before any request", async () => {
    const { remote, calls } = fakeRemote([{ result: { data: {} } }]);
    const result = await runHarness(options(remote, {}, { halted: true }));
    expect(result.refusal).toBe("halted");
    expect(calls).toHaveLength(0);
  });
});

describe("document guard through the harness", () => {
  const cases: Record<string, string> = {
    mutation: "mutation M($i: String!) { doIt(id: $i) { ok } }",
    subscription: "subscription S { changed { id } }",
    unparsable: "query Q { a ",
    "mutation behind a comment": "# query Q { a }\nmutation M { doIt { ok } }",
    "second operation hidden after a query": "query Q { a } mutation M { b }",
  };
  for (const [label, text] of Object.entries(cases)) {
    test(`${label} is refused and nothing is sent`, async () => {
      const { remote, calls } = fakeRemote([{ result: { data: {} } }]);
      const result = await runHarness(options(remote, { documentText: text }));
      expect(result.outcome).toBe("refused");
      expect(calls).toHaveLength(0);
      expect(fs.existsSync(path.join(dir, "live-scratch"))).toBe(false);
    });
  }

  test("the word in a comment or field name is not enough to refuse a real query", async () => {
    const { remote, calls } = fakeRemote([{ result: { data: { mutation: 1 } } }]);
    const text = "query Q { # mutation\n mutation }";
    const result = await runHarness(options(remote, { documentName: "Q", documentText: text }));
    expect(result.outcome).toBe("sent");
    expect(calls).toHaveLength(1);
  });
});

describe("dry listing", () => {
  test("prints the request and sends nothing", async () => {
    const { remote, calls } = fakeRemote([{ result: { data: {} } }]);
    const result = await runHarness(options(remote, { mode: "dry" }));
    expect(result.outcome).toBe("dry");
    expect(calls).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, "live-scratch"))).toBe(false);
    const stdout = lines.join("\n");
    expect(stdout).toContain(`request: POST https://${HOST}/nexus/v1/graphql`);
    expect(stdout).toContain("operation: getThing kind=query");
    expect(stdout).toContain("endpointId=...123456");
    expect(stdout).not.toContain(LONG_ID);
    expect(stdout).not.toMatch(/cookie|tok123|session=abc/i);
  });

  test("a mutation is refused in a dry listing too", async () => {
    const { remote } = fakeRemote([{}]);
    const result = await runHarness(
      options(remote, { mode: "dry", documentText: "mutation M { a }" }),
    );
    expect(result.outcome).toBe("refused");
    expect(lines.join("\n")).not.toContain("request:");
  });
});

describe("identity probe mode", () => {
  const forbidden: Reply = { err: new Error("Request failed with status code 403") };

  test("without the flag a 403 is classed and exactly one request is made", async () => {
    const { remote, calls } = fakeRemote([forbidden]);
    const result = await runHarness(options(remote, {}, { acknowledged: true, confirmed: true }));
    expect(result.class).toBe("ambiguousForbidden");
    expect(calls).toHaveLength(1);
  });

  test("with the flag and OG-LADDER recorded the ladder climbs, logs, and ends on the first clean answer", async () => {
    const { remote, calls } = fakeRemote([forbidden, { result: { data: { thing: 1 } } }]);
    const store = new MemoryIdentityStore({ acknowledged: true, confirmed: true });
    const result = await runHarness({ ...options(remote), identityProbe: true, store });
    expect(calls).toHaveLength(2);
    expect(result.class).toBe("ok");
    expect(result.ladder).toMatch(/^ok profile=P0-current attempts=1$/);
    expect(store.attempts).toHaveLength(1);
    expect(JSON.stringify(store.attempts)).not.toContain("session=abc");
  });

  test("with the flag but no OG-LADDER (the stub default) the ladder refuses and nothing more is sent", async () => {
    const { remote, calls } = fakeRemote([forbidden]);
    const result = await runHarness({ ...options(remote), identityProbe: true });
    expect(result.ladder).toBe("refused reason=unacknowledged");
    expect(calls).toHaveLength(1);
  });

  test("the ladder honours the halt marker", async () => {
    const { remote, calls } = fakeRemote([forbidden]);
    const store = new MemoryIdentityStore({ halted: true, acknowledged: true, confirmed: true });
    const result = await runHarness({ ...options(remote), identityProbe: true, store });
    expect(result.refusal).toBe("halted");
    expect(calls).toHaveLength(0);
  });

  test("the file backed store (real wiring) honours live-halt in a temp config dir", async () => {
    const configDir = path.join(dir, "config");
    const store = new FileIdentityStore({ configDir });
    expect(await store.isHalted()).toBe(false);
    fs.mkdirSync(configDir, { recursive: true });
    fs.writeFileSync(path.join(configDir, "live-halt"), "");
    expect(await store.isHalted()).toBe(true);
    const { remote, calls } = fakeRemote([forbidden]);
    const result = await runHarness({ ...options(remote), identityProbe: true, store });
    expect(result.refusal).toBe("halted");
    expect(calls).toHaveLength(0);
  });

  test("a ladder that keeps failing is bounded by the ladder rules and the read cap", async () => {
    const { remote, calls } = fakeRemote([forbidden]);
    const store = new MemoryIdentityStore({ acknowledged: true, confirmed: true });
    const result = await runHarness({ ...options(remote), identityProbe: true, store });
    // First request plus the identical retry, P1 and P2: four, then the ladder is exhausted.
    expect(calls.length).toBeLessThanOrEqual(4);
    expect(result.ladder).toMatch(/exhausted|stopped/);
  });
});
