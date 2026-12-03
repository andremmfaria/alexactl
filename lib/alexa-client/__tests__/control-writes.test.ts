import { describe, expect, test } from "@jest/globals";
import {
  DENIED_CATEGORY_WORDS,
  GraphqlClient,
  SetEndpointFeaturesClient,
  VERIFIED_FEATURES,
  buildSetEndpointFeatures,
  parseSetEndpointFeatures,
  unverifiedPayload,
  type Credentials,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  type SetEndpointFeaturesRequest,
} from "../src/index.js";

const creds: Credentials = {
  host: () => "alexa.example.test",
  cookie: () => "FAKE-COOKIE-VALUE",
  csrf: () => "FAKE-CSRF-VALUE",
};

class FakeTransport implements HttpTransport {
  readonly calls: HttpRequest[] = [];
  constructor(private readonly reply: HttpResponse) {}
  async request(req: HttpRequest): Promise<HttpResponse> {
    this.calls.push(req);
    return this.reply;
  }
}

const client = (t: HttpTransport, opts?: { allowUnverified?: boolean }) =>
  new SetEndpointFeaturesClient(new GraphqlClient({ transport: t, credentials: creds }), opts);

const req = (over: Partial<SetEndpointFeaturesRequest> = {}): SetEndpointFeaturesRequest => ({
  endpointId: "endpoint-1",
  displayCategory: "SMARTPLUG",
  featureName: "power",
  featureOperationName: "turnOn",
  ...over,
});

describe("buildSetEndpointFeatures", () => {
  test("builds the variables for one verified request", () => {
    const r = buildSetEndpointFeatures([req({ instance: "1" })]);
    expect(r).toEqual({
      status: "ok",
      variables: {
        input: {
          featureControlRequests: [
            {
              endpointId: "endpoint-1",
              featureName: "power",
              featureOperationName: "turnOn",
              instance: "1",
            },
          ],
        },
      },
    });
  });

  test.each(["LOCK", "SMARTLOCK", "DOOR", "GARAGE_DOOR", "CAMERA", "SECURITY_PANEL", "Security"])(
    "refuses deny listed category %s",
    (displayCategory) => {
      const r = buildSetEndpointFeatures([req({ displayCategory })]);
      expect(r.status).toBe("refused");
      if (r.status === "refused") expect(r.refusal.reason).toBe("deniedCategory");
    },
  );

  test("deny list covers the plan words", () => {
    for (const w of ["lock", "door", "garage", "gate", "security", "camera", "thermostat", "siren"])
      expect(DENIED_CATEGORY_WORDS).toContain(w);
  });

  test("refuses a missing or empty category", () => {
    for (const displayCategory of [undefined, "", "  "]) {
      const r = buildSetEndpointFeatures([req({ displayCategory })]);
      expect(r.status === "refused" && r.refusal.reason).toBe("unknownCategory");
    }
  });

  test("refuses unverified feature and operation names", () => {
    const a = buildSetEndpointFeatures([req({ featureName: "lockState" })]);
    expect(a.status === "refused" && a.refusal.reason).toBe("unverifiedFeature");
    const b = buildSetEndpointFeatures([req({ featureOperationName: "setLockState" })]);
    expect(b.status === "refused" && b.refusal.reason).toBe("unverifiedFeature");
    // a verified operation name under the wrong feature is unverified too
    const c = buildSetEndpointFeatures([
      req({ featureName: "power", featureOperationName: "setBrightness" }),
    ]);
    expect(c.status === "refused" && c.refusal.reason).toBe("unverifiedFeature");
  });

  test("allowUnverified lets an unverified name through but never a denied category", () => {
    const a = buildSetEndpointFeatures([req({ featureName: "mode" })], { allowUnverified: true });
    expect(a.status).toBe("ok");
    const b = buildSetEndpointFeatures([req({ featureName: "mode", displayCategory: "LOCK" })], {
      allowUnverified: true,
    });
    expect(b.status === "refused" && b.refusal.reason).toBe("deniedCategory");
  });

  test("one target per call", () => {
    for (const list of [[], [req(), req()], [req(), req({ endpointId: "endpoint-2" })]]) {
      const r = buildSetEndpointFeatures(list);
      expect(r.status === "refused" && r.refusal.reason).toBe("oneTarget");
    }
  });

  test("refuses a missing endpoint id", () => {
    const r = buildSetEndpointFeatures([req({ endpointId: "" })]);
    expect(r.status === "refused" && r.refusal.reason).toBe("invalidRequest");
  });

  test("verified table is the D11 set", () => {
    expect(VERIFIED_FEATURES).toEqual({
      power: ["turnOn", "turnOff"],
      brightness: ["setBrightness"],
      range: ["setRangeValue"],
    });
  });
});

describe("UnverifiedPayload", () => {
  test("only constructible for a verified feature and operation", () => {
    expect(unverifiedPayload("range", "setRangeValue", { v: 1 }).status).toBe("ok");
    expect(unverifiedPayload("lockState", "setLockState", { v: 1 }).status).toBe("refused");
  });

  test("a branded payload is carried into the variables, a raw one is refused", () => {
    const p = unverifiedPayload("brightness", "setBrightness", { level: 1 });
    if (p.status !== "ok") throw new Error("expected ok");
    const good = buildSetEndpointFeatures([
      req({ featureName: "brightness", featureOperationName: "setBrightness", payload: p.payload }),
    ]);
    expect(good.status).toBe("ok");
    if (good.status === "ok")
      expect(good.variables.input.featureControlRequests[0]?.payload).toEqual({ level: 1 });
    const raw = buildSetEndpointFeatures([
      req({
        featureName: "brightness",
        featureOperationName: "setBrightness",
        payload: { level: 1 } as never,
      }),
    ]);
    expect(raw.status === "refused" && raw.refusal.reason).toBe("invalidRequest");
  });

  test("a payload minted for another feature is refused", () => {
    const p = unverifiedPayload("range", "setRangeValue", {});
    if (p.status !== "ok") throw new Error("expected ok");
    const r = buildSetEndpointFeatures([req({ payload: p.payload })]);
    expect(r.status === "refused" && r.refusal.reason).toBe("invalidRequest");
  });
});

describe("parseSetEndpointFeatures", () => {
  test("splits the three lists and is clean only when errors are empty", () => {
    const clean = parseSetEndpointFeatures({
      setEndpointFeatures: {
        featureControlResponses: [
          {
            endpointId: "endpoint-1",
            featureName: "power",
            featureOperationName: "turnOn",
            code: "OK",
          },
        ],
        errors: [],
      },
    });
    expect(clean.success).toBe(true);
    expect(clean.featureControlResponses).toHaveLength(1);
    expect(clean.featureControlResponses[0]?.endpointId).toBe("endpoint-1");
    expect(clean.errors).toEqual([]);
    expect(clean.graphqlErrors).toEqual([]);

    const bad = parseSetEndpointFeatures({
      setEndpointFeatures: {
        featureControlResponses: [],
        errors: [{ endpointId: "endpoint-1", code: "E1", message: "nope" }],
      },
    });
    expect(bad.success).toBe(false);
    expect(bad.errors).toEqual([{ endpointId: "endpoint-1", code: "E1", message: "nope" }]);
  });

  test("accepts a single object where a list is expected", () => {
    const o = parseSetEndpointFeatures({
      setEndpointFeatures: { featureControlResponses: { endpointId: "endpoint-1" }, errors: null },
    });
    expect(o.featureControlResponses).toHaveLength(1);
    expect(o.success).toBe(true);
  });

  test("null or empty results are not a success", () => {
    expect(parseSetEndpointFeatures({ setEndpointFeatures: null }).success).toBe(false);
    expect(parseSetEndpointFeatures(null).success).toBe(false);
    expect(
      parseSetEndpointFeatures({ setEndpointFeatures: { featureControlResponses: [], errors: [] } })
        .success,
    ).toBe(false);
  });
});

describe("SetEndpointFeaturesClient", () => {
  test("sends exactly one mutation and parses the answer", async () => {
    const t = new FakeTransport({
      status: 200,
      body: {
        data: {
          setEndpointFeatures: {
            featureControlResponses: [{ endpointId: "endpoint-1", featureName: "power" }],
            errors: [],
          },
        },
      },
    });
    const r = await client(t).set([req()]);
    expect(t.calls).toHaveLength(1);
    const body = JSON.parse(t.calls[0]?.body ?? "{}") as {
      query: string;
      variables: { input: { featureControlRequests: unknown[] } };
    };
    expect(body.query).toContain("mutation SetEndpointFeatures");
    expect(body.variables.input.featureControlRequests).toHaveLength(1);
    expect(r.status).toBe("ok");
    if (r.status === "ok") expect(r.data.success).toBe(true);
  });

  test("refusal sends nothing", async () => {
    const t = new FakeTransport({ status: 200, body: {} });
    for (const displayCategory of ["LOCK", "DOOR", "GARAGE", "CAMERA", "SECURITY_PANEL"]) {
      const r = await client(t).set([req({ displayCategory })]);
      expect(r.status).toBe("refused");
    }
    const u = await client(t).set([req({ featureName: "lockState" })]);
    expect(u.status).toBe("refused");
    expect(t.calls).toHaveLength(0);
  });

  test("per item errors surface as an ok outcome that is not a success", async () => {
    const t = new FakeTransport({
      status: 200,
      body: {
        data: {
          setEndpointFeatures: {
            featureControlResponses: [],
            errors: [{ endpointId: "endpoint-1", code: "E1", message: "failed" }],
          },
        },
      },
    });
    const r = await client(t).set([req()]);
    expect(r.status === "ok" && r.data.success).toBe(false);
    expect(r.status === "ok" && r.data.errors).toHaveLength(1);
  });

  test("top level graphql errors fill the third list and drop the data", async () => {
    const t = new FakeTransport({
      status: 200,
      body: {
        errors: [{ message: "boom", extensions: { code: "X" } }],
        data: { setEndpointFeatures: { featureControlResponses: [{ endpointId: "endpoint-1" }] } },
      },
    });
    const r = await client(t).set([req()]);
    expect(r.status).toBe("ok");
    if (r.status === "ok") {
      expect(r.data.success).toBe(false);
      expect(r.data.graphqlErrors).toEqual([{ message: "boom", code: "X" }]);
      expect(r.data.featureControlResponses).toEqual([]);
    }
  });

  test("transport failure stays an error and is not retried", async () => {
    const t: HttpTransport = {
      request: async () => {
        throw new Error("down");
      },
    };
    const r = await client(t).set([req()]);
    expect(r.status).toBe("error");
  });
});
