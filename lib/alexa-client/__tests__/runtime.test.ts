import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "@jest/globals";
import { load } from "js-yaml";
import {
  CustomerSmartHomeDocument,
  DeleteDeviceGroupDocument,
} from "../src/generated/graphql/graphql.js";
import {
  GraphqlClient,
  P0_HEADER_RULES,
  RestClient,
  applyTransportHeaders,
  createHeaderProvider,
  graphqlValidators,
  restValidators,
  type Credentials,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  type ClassifyFn,
} from "../src/index.js";
import { restOperations } from "../src/generated/rest/operations.js";

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");

const creds: Credentials = {
  host: () => "alexa.example.test",
  cookie: () => "FAKE-COOKIE-VALUE",
  csrf: () => "FAKE-CSRF-VALUE",
  locale: () => "en-GB",
  timezoneId: () => "Europe/Dublin",
};

class FakeTransport implements HttpTransport {
  readonly calls: HttpRequest[] = [];
  constructor(private readonly reply: HttpResponse | (() => never) = { status: 200, body: {} }) {}
  async request(req: HttpRequest): Promise<HttpResponse> {
    this.calls.push(req);
    if (typeof this.reply === "function") this.reply();
    return this.reply as HttpResponse;
  }
}

const deps = (t: HttpTransport, extra: object = {}) => ({
  transport: t,
  credentials: creds,
  newRequestId: () => "req-1",
  ...extra,
});

describe("GraphqlClient", () => {
  test("sends exactly one plain {query, variables} POST with exact headers", async () => {
    const t = new FakeTransport({ status: 200, body: { data: { endpoints: { items: [] } } } });
    const r = await new GraphqlClient(deps(t)).run(CustomerSmartHomeDocument);
    expect(r.status).toBe("ok");
    expect(t.calls).toHaveLength(1);
    const c = t.calls[0];
    expect(c.method).toBe("POST");
    expect(c.host).toBe("alexa.example.test");
    expect(c.path).toBe("/nexus/v1/graphql");
    expect(c.idempotent).toBe(false);
    expect(c.headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
      "Accept-Language": "en-GB",
      "x-amzn-RequestId": "req-1",
    });
    const body = JSON.parse(c.body as string) as Record<string, unknown>;
    expect(Array.isArray(body)).toBe(false);
    expect(Object.keys(body).sort()).toEqual(["query", "variables"]);
    expect(body["query"]).toBe(String(CustomerSmartHomeDocument));
    expect(body["variables"]).toEqual({});
    expect(c.body).not.toMatch(/extensions|persistedQuery|sha256Hash/);
    expect(JSON.stringify(c)).not.toMatch(/FAKE-COOKIE|FAKE-CSRF/);
  });

  test("passes variables through and marks a mutation as a write", async () => {
    const t = new FakeTransport({
      status: 200,
      body: { data: { deleteDeviceGroup: { deviceGroupId: "g1" } } },
    });
    const r = await new GraphqlClient(deps(t)).run(DeleteDeviceGroupDocument, {
      deviceGroupId: "g1",
    });
    expect(r.status).toBe("ok");
    const c = t.calls[0];
    expect((JSON.parse(c.body as string) as { variables: unknown }).variables).toEqual({
      deviceGroupId: "g1",
    });
    expect(c.idempotent).toBe(false);
  });

  test("any errors entry is a failure even with data present", async () => {
    const t = new FakeTransport({
      status: 200,
      body: {
        data: { endpoints: { items: [] } },
        errors: [{ message: "boom", path: ["endpoints", 0], extensions: { code: "X" } }, "bad"],
      },
    });
    const r = await new GraphqlClient(deps(t)).run(CustomerSmartHomeDocument);
    expect(r).toEqual({
      status: "error",
      error: {
        kind: "graphqlErrors",
        message: "2 graphql error(s)",
        operation: "CustomerSmartHome",
        graphqlErrors: [
          { message: "boom", code: "X", path: ["endpoints", 0] },
          { message: "malformed error item" },
        ],
      },
    });
  });

  test("a non array errors value and an empty array", async () => {
    const bad = new FakeTransport({ status: 200, body: { data: {}, errors: { message: "x" } } });
    expect((await new GraphqlClient(deps(bad)).run(CustomerSmartHomeDocument)).status).toBe(
      "error",
    );
    const empty = new FakeTransport({
      status: 200,
      body: { data: { endpoints: { items: [] } }, errors: [] },
    });
    expect((await new GraphqlClient(deps(empty)).run(CustomerSmartHomeDocument)).status).toBe("ok");
  });

  test("missing data, array body, text body and failed validation are shape errors", async () => {
    for (const body of [{}, { data: null }, [], "plain text", { data: { endpoints: 5 } }]) {
      const r = await new GraphqlClient(deps(new FakeTransport({ status: 200, body }))).run(
        CustomerSmartHomeDocument,
      );
      expect(r.status === "error" && r.error.kind).toBe("shape");
    }
  });

  test("validation issues carry paths and codes only", async () => {
    const r = await new GraphqlClient(
      deps(new FakeTransport({ status: 200, body: { data: { endpoints: "SECRET-VALUE" } } })),
    ).run(CustomerSmartHomeDocument);
    expect(JSON.stringify(r)).not.toContain("SECRET-VALUE");
  });

  test("transport throw becomes a transport error without the thrown text, and is not retried", async () => {
    const t = new FakeTransport(() => {
      throw new Error("cookie=FAKE-COOKIE-VALUE");
    });
    const r = await new GraphqlClient(deps(t)).run(CustomerSmartHomeDocument);
    expect(r.status === "error" && r.error.kind).toBe("transport");
    expect(JSON.stringify(r)).not.toContain("FAKE-COOKIE");
    expect(t.calls).toHaveLength(1);
  });

  test("injected classifier runs first and its error wins", async () => {
    const classify: ClassifyFn = (res, op) =>
      res.status === 403 ? { kind: "ambiguousForbidden", message: "m", operation: op.id } : null;
    const r = await new GraphqlClient(
      deps(new FakeTransport({ status: 403, body: { data: {} } }), { classify }),
    ).run(CustomerSmartHomeDocument);
    expect(r.status === "error" && r.error.kind).toBe("ambiguousForbidden");
  });

  test("default classifier: 401, 429, 5xx, text body; absent status passes", async () => {
    const kinds: [HttpResponse, string][] = [
      [{ status: 401, body: {} }, "auth"],
      [{ status: 429, body: {} }, "rateLimited"],
      [{ status: 503, body: {} }, "transport"],
      [{ body: "plain text" }, "shape"],
      [{ body: "<html>" }, "ambiguousForbidden"],
    ];
    for (const [res, kind] of kinds) {
      const r = await new GraphqlClient(deps(new FakeTransport(res))).run(
        CustomerSmartHomeDocument,
      );
      expect(r.status === "error" && r.error.kind).toBe(kind);
    }
    const noStatus = new FakeTransport({ body: { data: { endpoints: { items: [] } } } });
    expect((await new GraphqlClient(deps(noStatus)).run(CustomerSmartHomeDocument)).status).toBe(
      "ok",
    );
  });

  test("host comes from credentials and must be a bare host; no traffic otherwise", async () => {
    const t = new FakeTransport();
    const bad = { ...creds, host: () => "https://evil.example/x" };
    const r = await new GraphqlClient({ transport: t, credentials: bad }).run(
      CustomerSmartHomeDocument,
    );
    expect(r.status === "error" && r.error.kind).toBe("transport");
    expect(t.calls).toHaveLength(0);
  });

  test("an unregistered document sends nothing", async () => {
    const t = new FakeTransport();
    const doc = {
      toString: () => "query Nope { a }",
    } as unknown as typeof CustomerSmartHomeDocument;
    const r = await new GraphqlClient(deps(t)).run(doc);
    expect(r.status).toBe("error");
    expect(t.calls).toHaveLength(0);
  });

  test("header provider output is sanitized and the request id stays runtime owned", async () => {
    const t = new FakeTransport({ status: 200, body: { data: { endpoints: { items: [] } } } });
    const headerProvider = {
      headers: () => ({
        "user-agent": "UA Agent/alexactl",
        Cookie: "x",
        CSRF: "y",
        "x-amzn-requestid": "z",
        "X-Other": "1",
      }),
    };
    await new GraphqlClient(deps(t, { headerProvider })).run(CustomerSmartHomeDocument);
    expect(t.calls[0].headers).toEqual({
      Accept: "application/json",
      "Content-Type": "application/json",
      "User-Agent": "UA Agent/alexactl",
      "X-Other": "1",
      "x-amzn-RequestId": "req-1",
    });
  });

  test("every GraphQL operation has a registered validator", () => {
    expect(graphqlValidators.size).toBe(17);
    expect(graphqlValidators.has("CustomerSmartHome")).toBe(true);
    expect(graphqlValidators.has("automations")).toBe(true);
  });
});

describe("RestClient", () => {
  test("GET is the only idempotent method and builds the path with & joins", async () => {
    const t = new FakeTransport({ status: 200, body: { any: 1 } });
    const r = await new RestClient(deps(t)).call("GetActivities", {
      params: { size: 5, offset: 2 },
    });
    expect(r).toEqual({ status: "ok", data: { any: 1 } });
    const c = t.calls[0];
    expect(c.method).toBe("GET");
    expect(c.path).toBe("/api/activities?size=5&offset=2");
    expect(c.idempotent).toBe(true);
    expect(c.body).toBeUndefined();
    expect(c.headers).toEqual({
      Accept: "application/json",
      "Accept-Language": "en-GB",
      "x-amzn-RequestId": "req-1",
    });
  });

  test("no non GET operation is ever sent idempotent, and each call is one request", async () => {
    let n = 0;
    for (const op of restOperations) {
      const t = new FakeTransport({ status: 200, body: {} });
      const params: Record<string, string> = {};
      for (const p of [...op.pathParams, ...op.query]) params[p] = "v";
      await new RestClient(deps(t)).call(op.id, { params, body: { a: 1 } });
      expect(t.calls).toHaveLength(1);
      const c = t.calls[0];
      expect(c.idempotent).toBe(op.method === "GET");
      if (op.method === "GET") expect(c.body).toBeUndefined();
      else expect(c.body).toBe(JSON.stringify({ a: 1 }));
      n++;
    }
    expect(n).toBe(restOperations.length);
    expect(restValidators.size).toBeGreaterThanOrEqual(restOperations.length);
  });

  test("deprecated operations and missing path params send nothing", async () => {
    const t = new FakeTransport();
    const rc = new RestClient(deps(t));
    expect((await rc.call("GetState")).status).toBe("error");
    const withPath = restOperations.find((o) => o.pathParams.length > 0);
    expect((await rc.call(withPath?.id ?? "GetActivities")).status).toBe("error");
    expect(t.calls).toHaveLength(0);
  });

  test("routines scope adds the routines headers", async () => {
    const t = new FakeTransport({ status: 200, body: {} });
    const op = restOperations.find(
      (o) => o.path.startsWith("/api/behaviors") && o.pathParams.length === 0 && o.method === "GET",
    );
    await new RestClient(deps(t)).call(op?.id ?? "GetBehaviors");
    const h = t.calls[0].headers;
    expect(h["Routines-Version"]).toBe("3.0.286155");
    expect(h["x-amzn-TimezoneId"]).toBe("Europe/Dublin");
  });

  test("a write without a csrf value is refused before sending", async () => {
    const t = new FakeTransport();
    const w = restOperations.find((o) => o.method === "POST" && o.pathParams.length === 0);
    const r = await new RestClient({
      transport: t,
      credentials: { ...creds, csrf: () => "" },
    }).call(w?.id ?? "CreateBehavior");
    expect(r.status === "error" && r.error.kind).toBe("auth");
    expect(t.calls).toHaveLength(0);
  });
});

describe("headers", () => {
  test("P0 rules match spec/profiles.yaml", () => {
    const doc = load(readFileSync(join(PKG, "spec/profiles.yaml"), "utf8")) as {
      headers: { name: string; valueKind: string; value?: string; scope: string }[];
    };
    const strip = (h: { name: string; valueKind: string; value?: string; scope: string }) => ({
      name: h.name,
      valueKind: h.valueKind,
      scope: h.scope,
      ...(h.value !== undefined ? { value: h.value } : {}),
    });
    expect(P0_HEADER_RULES).toEqual(doc.headers.map(strip));
  });

  test("a profile provider adds the user agent; applyTransportHeaders adds cookie and csrf", () => {
    const p = createHeaderProvider({ rules: P0_HEADER_RULES, userAgent: "UA Agent/alexactl" });
    const h = p.headers({
      protocol: "rest",
      operationId: "x",
      write: false,
      scope: "all",
      credentials: creds,
    });
    expect(h).toEqual({ "User-Agent": "UA Agent/alexactl", "Accept-Language": "en-GB" });
    expect(applyTransportHeaders({ A: "b" }, creds)).toEqual({
      A: "b",
      Cookie: "FAKE-COOKIE-VALUE",
      csrf: "FAKE-CSRF-VALUE",
    });
  });
});
