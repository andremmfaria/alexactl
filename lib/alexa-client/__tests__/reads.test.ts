import { describe, expect, test } from "@jest/globals";
import {
  GraphqlClient,
  customerSmartHome,
  endpointState,
  listDeviceGroups,
  listEndpoints,
  type Credentials,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from "../src/index.js";

const creds: Credentials = { host: () => "alexa.example.test", cookie: () => "C", csrf: () => "T" };

class Fake implements HttpTransport {
  readonly calls: HttpRequest[] = [];
  constructor(private readonly reply: HttpResponse) {}
  async request(req: HttpRequest): Promise<HttpResponse> {
    this.calls.push(req);
    return this.reply;
  }
}

const setup = (body: unknown) => {
  const t = new Fake({ status: 200, body });
  return { t, client: new GraphqlClient({ transport: t, credentials: creds }) };
};
const data = (d: unknown) => ({ data: d });

describe("listEndpoints", () => {
  const ep = (id: unknown) => ({
    id,
    enablement: "ENABLED",
    friendlyNameObject: { value: { text: "Lamp" } },
  });

  test("present and absent in a clean answer; one request", async () => {
    const { t, client } = setup(data({ listEndpoints: { endpoints: [ep("a"), ep("b")] } }));
    const r = await listEndpoints(client, ["a", "zz"]);
    expect(t.calls).toHaveLength(1);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.results[0]).toMatchObject({
      id: "a",
      status: "present",
      endpoint: { friendlyName: "Lamp", enablement: "ENABLED" },
    });
    expect(r.results[1]).toEqual({ id: "zz", status: "absent" });
  });

  test("empty clean list gives absent", async () => {
    const { client } = setup(data({ listEndpoints: { endpoints: [] } }));
    const r = await listEndpoints(client, ["a"]);
    expect(r).toEqual({ status: "ok", results: [{ id: "a", status: "absent" }] });
  });

  test("null node is unknown, never absent", async () => {
    const { client } = setup(data({ listEndpoints: null }));
    expect(await listEndpoints(client, ["a"])).toMatchObject({ status: "unknown", reason: "null" });
  });

  test("null endpoints list is unknown", async () => {
    const { client } = setup(data({ listEndpoints: { endpoints: null } }));
    expect(await listEndpoints(client, ["a"])).toMatchObject({
      status: "unknown",
      reason: "incomplete",
    });
  });

  test("entry without id makes missing ids unknown, found ids stay present", async () => {
    const { client } = setup(data({ listEndpoints: { endpoints: [ep("a"), ep(null)] } }));
    const r = await listEndpoints(client, ["a", "b"]);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.results.map((x) => x.status)).toEqual(["present", "unknown"]);
  });

  test("GraphQL errors are unknown, never absent, even with data", async () => {
    const { client } = setup({
      errors: [{ message: "boom" }],
      data: { listEndpoints: { endpoints: [] } },
    });
    const r = await listEndpoints(client, ["a"]);
    expect(r).toMatchObject({
      status: "unknown",
      reason: "error",
      error: { kind: "graphqlErrors" },
    });
  });

  test("malformed envelope is unknown", async () => {
    // An HTML page where JSON is expected is classified as ambiguousForbidden (D7, T3.5).
    const kinds: [unknown, string][] = [
      ["<html>", "ambiguousForbidden"],
      [[], "shape"],
      [{ nope: 1 }, "shape"],
      [{ data: null }, "shape"],
    ];
    for (const [body, kind] of kinds) {
      const { client } = setup(body);
      expect(await listEndpoints(client, ["a"])).toMatchObject({
        status: "unknown",
        reason: "error",
        error: { kind },
      });
    }
  });
});

describe("endpointState", () => {
  const node = (over: object = {}) => ({
    id: "e1",
    enablement: "ENABLED",
    features: [
      {
        name: "power",
        instance: null,
        properties: [
          { type: "Power", name: "powerState", powerStateValue: "ON" },
          { type: "BrandNewThing", name: "x", extra: 1 },
        ],
      },
    ],
    ...over,
  });

  test("sends the endpoint id variable and keeps unknown feature types", async () => {
    const { t, client } = setup(data({ endpoint: node() }));
    const r = await endpointState(client, "e1");
    expect(JSON.parse(t.calls[0].body as string).variables).toEqual({ endpointId: "e1" });
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    const props = r.endpoint.features[0].properties;
    expect(props.map((p) => p.type)).toEqual(["Power", "BrandNewThing"]);
    expect(props[1].raw).toMatchObject({ extra: 1 });
  });

  test("null node is unknown, not absent", async () => {
    const { client } = setup(data({ endpoint: null }));
    expect(await endpointState(client, "e1")).toMatchObject({ status: "unknown", reason: "null" });
  });

  test("missing or null features list is unknown", async () => {
    for (const features of [undefined, null]) {
      const { client } = setup(data({ endpoint: node({ features }) }));
      expect(await endpointState(client, "e1")).toMatchObject({
        status: "unknown",
        reason: "incomplete",
      });
    }
  });

  test("empty features list is ok", async () => {
    const { client } = setup(data({ endpoint: node({ features: [] }) }));
    const r = await endpointState(client, "e1");
    expect(r).toEqual({
      status: "ok",
      endpoint: { id: "e1", enablement: "ENABLED", features: [] },
    });
  });

  test("id mismatch is unknown", async () => {
    const { client } = setup(data({ endpoint: node({ id: "other" }) }));
    expect(await endpointState(client, "e1")).toMatchObject({
      status: "unknown",
      reason: "malformed",
    });
  });

  test("GraphQL errors and malformed envelope are unknown", async () => {
    const a = setup({ errors: [{ message: "denied" }], data: { endpoint: null } });
    expect(await endpointState(a.client, "e1")).toMatchObject({
      status: "unknown",
      reason: "error",
    });
    const b = setup("garbage");
    expect(await endpointState(b.client, "e1")).toMatchObject({
      status: "unknown",
      reason: "error",
    });
  });
});

describe("listDeviceGroups", () => {
  const group = (id: unknown, items: unknown = [{ id: "m1", endpointId: "e1" }]) => ({
    id,
    friendlyName: { value: { text: "Den" } },
    memberDevices: { items },
    childDeviceGroups: [{ id: "c1" }],
  });
  const page = (over: object = {}) =>
    data({
      listDeviceGroups: {
        deviceGroups: [group("g1")],
        completeResult: true,
        paginationInfo: { totalCount: 1, nextToken: null },
        ...over,
      },
    });

  test("complete answer parses groups", async () => {
    const { client } = setup(page());
    const r = await listDeviceGroups(client);
    expect(r.status).toBe("ok");
    if (r.status !== "ok") return;
    expect(r.groups[0]).toMatchObject({
      id: "g1",
      name: "Den",
      childGroupIds: ["c1"],
      members: [{ id: "m1", endpointId: "e1" }],
    });
  });

  test("empty complete list is ok with no groups", async () => {
    const { client } = setup(page({ deviceGroups: [] }));
    expect(await listDeviceGroups(client)).toEqual({ status: "ok", groups: [] });
  });

  test("not complete or paged is unknown", async () => {
    const a = setup(page({ completeResult: false }));
    expect(await listDeviceGroups(a.client)).toMatchObject({
      status: "unknown",
      reason: "incomplete",
    });
    const b = setup(page({ paginationInfo: { totalCount: 9, nextToken: "n" } }));
    expect(await listDeviceGroups(b.client)).toMatchObject({
      status: "unknown",
      reason: "incomplete",
    });
    const c = setup(page({ completeResult: undefined }));
    expect(await listDeviceGroups(c.client)).toMatchObject({
      status: "unknown",
      reason: "incomplete",
    });
  });

  test("null node, null groups, group without id, member without id are unknown", async () => {
    expect(await listDeviceGroups(setup(data({ listDeviceGroups: null })).client)).toMatchObject({
      status: "unknown",
      reason: "null",
    });
    expect(await listDeviceGroups(setup(page({ deviceGroups: null })).client)).toMatchObject({
      status: "unknown",
      reason: "incomplete",
    });
    expect(
      await listDeviceGroups(setup(page({ deviceGroups: [group(null)] })).client),
    ).toMatchObject({ status: "unknown", reason: "malformed" });
    expect(
      await listDeviceGroups(setup(page({ deviceGroups: [group("g", [{ id: null }])] })).client),
    ).toMatchObject({ status: "unknown", reason: "malformed" });
  });

  test("GraphQL errors and malformed envelope are unknown", async () => {
    expect(await listDeviceGroups(setup({ errors: [{ message: "x" }] }).client)).toMatchObject({
      status: "unknown",
      reason: "error",
    });
    expect(await listDeviceGroups(setup(42).client)).toMatchObject({
      status: "unknown",
      reason: "error",
    });
  });
});

describe("customerSmartHome", () => {
  const item = (id: unknown) => ({
    id,
    endpointId: "ep",
    friendlyName: "Plain",
    friendlyNameObject: { value: { text: "Lamp" } },
  });

  test("returns items", async () => {
    const { client } = setup(data({ endpoints: { items: [item("a")] } }));
    const r = await customerSmartHome(client);
    expect(r).toMatchObject({
      status: "ok",
      items: [{ id: "a", endpointId: "ep", friendlyName: "Lamp" }],
    });
  });

  test("null node, null items, item without id are unknown", async () => {
    expect(await customerSmartHome(setup(data({ endpoints: null })).client)).toMatchObject({
      status: "unknown",
      reason: "null",
    });
    expect(
      await customerSmartHome(setup(data({ endpoints: { items: null } })).client),
    ).toMatchObject({ status: "unknown", reason: "incomplete" });
    expect(
      await customerSmartHome(
        setup(data({ endpoints: { items: [{ friendlyName: "x" }] } })).client,
      ),
    ).toMatchObject({ status: "unknown", reason: "malformed" });
  });

  test("GraphQL errors and malformed envelope are unknown", async () => {
    expect(await customerSmartHome(setup({ errors: [{ message: "x" }] }).client)).toMatchObject({
      status: "unknown",
      reason: "error",
    });
    expect(await customerSmartHome(setup("<html>").client)).toMatchObject({
      status: "unknown",
      reason: "error",
    });
  });
});
