import { describe, expect, test } from "@jest/globals";
import { validateProfiles, validateSpecJson } from "../src/spec/index.js";

// Synthetic profile data only: no real user agent strings, no account values.
const ev = [{ id: "ev-1", source: "spec-section", ref: "R-010#4.2" }];
const profile = (id: string, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  id,
  format: "ios-bridge",
  userAgentBase: "ExampleAgent/1.0",
  postfix: "Agent/alexactl",
  enabled: true,
  inLadder: id !== "P0-current",
  writesAllowed: id === "P0-current",
  evidence: ev,
  ...over,
});
const p3 = (over: Record<string, unknown> = {}): Record<string, unknown> =>
  profile("P3-android-bridge", {
    format: "android-bridge",
    userAgentBase: null,
    bracketKeys: ["PLATFORM", "SDK"],
    enabled: false,
    inLadder: false,
    ...over,
  });
const doc = (profiles?: Record<string, unknown>[], headers: unknown[] = []): unknown => ({
  schemaVersion: 1,
  postfix: "Agent/alexactl",
  profiles: profiles ?? [
    profile("P0-current"),
    profile("P1-ios-bridge"),
    profile("P2-ios-webview"),
    p3(),
  ],
  headers,
});
const header = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  name: "Example-Header",
  valueKind: "constant",
  value: "1.0.0",
  scope: "all",
  label: "CONFIRMED-static",
  evidence: ev,
  ...over,
});

describe("profiles validator", () => {
  test("accepts a well formed document", () => {
    expect(validateProfiles(doc([], [header()])).ok).toBe(false); // empty profile list
    expect(validateProfiles(doc(undefined, [header()])).ok).toBe(true);
  });
  test("rejects a profile without the postfix", () => {
    const bad = doc([
      profile("P0-current", { postfix: "" }),
      profile("P1-ios-bridge"),
      profile("P2-ios-webview"),
      p3(),
    ]);
    expect(validateProfiles(bad).ok).toBe(false);
  });
  test("rejects a base that carries the postfix itself", () => {
    const bad = doc([
      profile("P0-current", { userAgentBase: "X Agent/alexactl" }),
      profile("P1-ios-bridge"),
      profile("P2-ios-webview"),
      p3(),
    ]);
    expect(validateProfiles(bad).ok).toBe(false);
  });
  test("rejects an enabled P3, a P3 with a base, and a P3 in the ladder", () => {
    for (const over of [{ enabled: true }, { userAgentBase: "X" }, { inLadder: true }]) {
      const bad = doc([
        profile("P0-current"),
        profile("P1-ios-bridge"),
        profile("P2-ios-webview"),
        p3(over),
      ]);
      expect(validateProfiles(bad).ok).toBe(false);
    }
  });
  test("rejects a write allowed outside P0 and a P0 in the ladder", () => {
    const base = [profile("P1-ios-bridge"), profile("P2-ios-webview"), p3()];
    expect(
      validateProfiles(
        doc([
          profile("P0-current"),
          profile("P1-ios-bridge", { writesAllowed: true }),
          base[1],
          p3(),
        ]),
      ).ok,
    ).toBe(false);
    expect(validateProfiles(doc([profile("P0-current", { inLadder: true }), ...base])).ok).toBe(
      false,
    );
  });
  test("rejects a missing profile, wrong order, and missing evidence", () => {
    expect(validateProfiles(doc([profile("P0-current"), profile("P1-ios-bridge")])).ok).toBe(false);
    expect(
      validateProfiles(
        doc([profile("P1-ios-bridge"), profile("P0-current"), profile("P2-ios-webview"), p3()]),
      ).ok,
    ).toBe(false);
    expect(
      validateProfiles(
        doc([
          profile("P0-current", { evidence: [] }),
          profile("P1-ios-bridge"),
          profile("P2-ios-webview"),
          p3(),
        ]),
      ).ok,
    ).toBe(false);
  });
  test("rejects unknown keys, bad labels, a constant without a value, duplicate headers", () => {
    expect(validateProfiles({ ...(doc() as object), extra: 1 }).ok).toBe(false);
    expect(validateProfiles(doc(undefined, [header({ label: "MAYBE" })])).ok).toBe(false);
    expect(validateProfiles(doc(undefined, [header({ value: undefined })])).ok).toBe(false);
    expect(validateProfiles(doc(undefined, [header({ valueKind: "cookie-copy" })])).ok).toBe(false);
    expect(
      validateProfiles(doc(undefined, [header(), header({ name: "example-header" })])).ok,
    ).toBe(false);
  });
  test("errors carry paths and codes, never the input text", () => {
    const res = validateProfiles(doc(undefined, [header({ label: "SECRET-TEXT" })]));
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.errors.join()).not.toContain("SECRET-TEXT");
  });
});

describe("spec.json host and profile reference fields", () => {
  const base = {
    specVersion: "0.0.0",
    source: {
      apkVersionName: null,
      apkVersionCode: null,
      apkSha256: null,
      bundleVersion: null,
      extractionDate: null,
      provenanceVerdict: null,
    },
    generators: { typespec: null, codegen: null, openapiTypescript: null, emitter: null },
    contentHash: null,
  };
  const host = {
    host: "example.test",
    marketplaces: ["US"],
    allowedSet: true,
    label: "CONFIRMED-static",
  };
  test("accepts hosts and a profiles reference, and still accepts neither", () => {
    expect(validateSpecJson(base).ok).toBe(true);
    expect(
      validateSpecJson({
        ...base,
        hosts: [host],
        profiles: { file: "profiles.yaml", ids: ["P0-current"] },
      }).ok,
    ).toBe(true);
  });
  test("rejects a malformed host and another profiles file", () => {
    expect(validateSpecJson({ ...base, hosts: [{ ...host, host: "Bad Host/x" }] }).ok).toBe(false);
    expect(validateSpecJson({ ...base, hosts: [{ ...host, label: "NOPE" }] }).ok).toBe(false);
    expect(validateSpecJson({ ...base, profiles: { file: "other.yaml", ids: [] } }).ok).toBe(false);
  });
});
