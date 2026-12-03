import { describe, expect, test } from "@jest/globals";
import {
  GRAPHQL_PATH,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from "@andremmfaria/alexa-client";
import type { Clock } from "../../../../lib/alexa-client/src/identity/index.js";
import {
  GuardRefusal,
  GuardedTransport,
  READ_CAP,
  checkReadDocument,
  checkReadRequest,
  type RefusalReason,
} from "../guard.js";

const reasonOf = (fn: () => unknown): RefusalReason | undefined => {
  try {
    fn();
  } catch (err) {
    if (err instanceof GuardRefusal) return err.reason;
    throw err;
  }
  return undefined;
};

describe("checkReadDocument guard matrix", () => {
  test("a named query is accepted", () => {
    expect(checkReadDocument("query listEndpoints { listEndpoints { id } }")).toEqual({
      kind: "query",
      name: "listEndpoints",
    });
  });

  test("a mutation is refused", () => {
    expect(reasonOf(() => checkReadDocument("mutation M { setThing(id: 1) { ok } }"))).toBe(
      "not-a-query",
    );
  });

  test("a subscription is refused", () => {
    expect(reasonOf(() => checkReadDocument("subscription S { changed { id } }"))).toBe(
      "not-a-query",
    );
  });

  test("an unparsable document is refused (fail closed)", () => {
    expect(reasonOf(() => checkReadDocument("query Q { a "))).toBe("parse-error");
    expect(reasonOf(() => checkReadDocument(""))).toBe("parse-error");
  });

  test("a mutation hidden behind a comment that says query is still refused", () => {
    const text = "# query Q { a }\nmutation M { doIt { ok } }";
    expect(reasonOf(() => checkReadDocument(text))).toBe("not-a-query");
  });

  test("the word in a comment or a field name does not refuse a real query", () => {
    const comment = "query Q { # mutation is only a word here\n a }";
    const field = "query Q { mutation subscription }";
    expect(checkReadDocument(comment).kind).toBe("query");
    expect(checkReadDocument(field).kind).toBe("query");
  });

  test("a query with a trailing mutation is refused as two operations", () => {
    expect(reasonOf(() => checkReadDocument("query Q { a } mutation M { b }"))).toBe(
      "multiple-operations",
    );
  });

  test("an anonymous operation, a fragment only file and a type definition are refused", () => {
    expect(reasonOf(() => checkReadDocument("{ a }"))).toBe("unnamed-operation");
    expect(reasonOf(() => checkReadDocument("fragment F on T { a }"))).toBe("no-operation");
    expect(reasonOf(() => checkReadDocument("type Query { a: Int }"))).toBe(
      "non-executable-definition",
    );
  });
});

const HOST = "alexa.amazon.co.uk";
const req = (over: Partial<HttpRequest>): HttpRequest => ({
  method: "GET",
  host: HOST,
  path: "/api/x",
  headers: {},
  idempotent: true,
  ...over,
});
const gql = (query: string, extra: Record<string, unknown> = {}): HttpRequest =>
  req({
    method: "POST",
    path: GRAPHQL_PATH,
    idempotent: false,
    body: JSON.stringify({ query, variables: {}, ...extra }),
  });

describe("checkReadRequest guard matrix", () => {
  test("a GET REST request passes, any other REST method is refused", () => {
    expect(checkReadRequest(req({}))).toBeNull();
    for (const method of ["POST", "PUT", "DELETE"] as const) {
      expect(reasonOf(() => checkReadRequest(req({ method })))).toBe("non-get-rest");
    }
    expect(reasonOf(() => checkReadRequest(req({ body: "{}" })))).toBe("non-get-rest");
  });

  test("a GraphQL POST of a query passes, a GET to the GraphQL path is refused", () => {
    expect(checkReadRequest(gql("query Q { a }"))?.name).toBe("Q");
    expect(reasonOf(() => checkReadRequest(req({ path: GRAPHQL_PATH })))).toBe("graphql-not-post");
  });

  test("a mutation in the request body is refused", () => {
    expect(reasonOf(() => checkReadRequest(gql("mutation M { a }")))).toBe("not-a-query");
  });

  test("a batch array, extra keys and a non JSON body are refused", () => {
    const batch = req({
      method: "POST",
      path: GRAPHQL_PATH,
      idempotent: false,
      body: JSON.stringify([{ query: "query Q { a }" }]),
    });
    expect(reasonOf(() => checkReadRequest(batch))).toBe("bad-graphql-body");
    expect(reasonOf(() => checkReadRequest(gql("query Q { a }", { extensions: {} })))).toBe(
      "bad-graphql-body",
    );
    expect(
      reasonOf(() =>
        checkReadRequest(req({ method: "POST", path: GRAPHQL_PATH, body: "not json" })),
      ),
    ).toBe("bad-graphql-body");
  });
});

function fakeClock(): Clock & { sleeps: number[] } {
  let t = 1000;
  const sleeps: number[] = [];
  return {
    sleeps,
    now: () => t,
    sleep: (ms) => {
      sleeps.push(ms);
      t += ms;
      return Promise.resolve();
    },
  };
}

describe("GuardedTransport", () => {
  const answer: HttpResponse = { body: { ok: 1 } };
  const inner = (): HttpTransport & { calls: number } => {
    const t = { calls: 0, request: () => Promise.resolve(answer) };
    return {
      get calls() {
        return t.calls;
      },
      request: () => {
        t.calls += 1;
        return t.request();
      },
    };
  };

  test("the read cap is 60 requests at 600 ms spacing (D-029) and the 61st never reaches the wire", async () => {
    expect(READ_CAP).toEqual({ maxRequests: 60, spacingMs: 600 });
    const wire = inner();
    const clock = fakeClock();
    const guarded = new GuardedTransport(wire, { isHalted: () => Promise.resolve(false), clock });
    for (let i = 0; i < 60; i += 1) await guarded.request(req({}));
    await expect(guarded.request(req({}))).rejects.toMatchObject({ reason: "read-cap" });
    expect(wire.calls).toBe(60);
    expect(guarded.sentCount).toBe(60);
    // First request needs no wait; every later one waits out the 600 ms spacing.
    expect(clock.sleeps).toHaveLength(59);
    expect(clock.sleeps.every((ms) => ms === 600)).toBe(true);
  });

  test("a halt marker stops the very next request, even mid run", async () => {
    const wire = inner();
    let halted = false;
    const guarded = new GuardedTransport(wire, {
      isHalted: () => Promise.resolve(halted),
      clock: fakeClock(),
    });
    await guarded.request(req({}));
    halted = true;
    await expect(guarded.request(req({}))).rejects.toMatchObject({ reason: "halted" });
    expect(wire.calls).toBe(1);
  });

  test("a non GET REST request and a mutation never reach the wire", async () => {
    const wire = inner();
    const guarded = new GuardedTransport(wire, {
      isHalted: () => Promise.resolve(false),
      clock: fakeClock(),
    });
    await expect(guarded.request(req({ method: "DELETE" }))).rejects.toMatchObject({
      reason: "non-get-rest",
    });
    await expect(guarded.request(gql("mutation M { a }"))).rejects.toMatchObject({
      reason: "not-a-query",
    });
    expect(wire.calls).toBe(0);
    expect(guarded.refusals).toEqual(["non-get-rest", "not-a-query"]);
  });
});
