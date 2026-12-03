import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "@jest/globals";
import { load } from "js-yaml";
import { validateProfiles, validateSpecJson } from "../../../lib/alexa-client/src/spec/index.ts";
import {
  extractHosts,
  extractIdentity,
  pretty,
  renderProfiles,
  renderSpecJson,
} from "../identity.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const read = (rel: string): string => readFileSync(join(root, rel), "utf8");
const research = (f: string): string => read(`docs/project/research/${f}`);
const real = () => ({
  spec: research("R-010-alexa-app-api-spec.md"),
  sources: research("R-008-alexa-api-sources.md"),
  callsites: research("R-011-alexa-app-rest-callsites.md"),
});

describe("identity extractor on the committed research", () => {
  const out = extractIdentity(real());

  test("16 distinct web API hosts from the table (the text of 15 loses)", () => {
    expect(out.hosts).toHaveLength(16);
    expect(new Set(out.hosts.map((h) => h.host)).size).toBe(16);
    expect(out.hosts.filter((h) => h.allowedSet)).toHaveLength(13);
    const gb = out.hosts.find((h) => h.host === "alexa.amazon.co.uk");
    expect(gb).toMatchObject({ marketplaces: ["GB"], inferredMarketplaces: ["IE"] });
    expect(out.hosts.filter((h) => !h.allowedSet).map((h) => h.host)).toEqual([
      "alexa.amazon.cn",
      "alexa.amazon.id",
      "alexa.amazon.ru",
    ]);
  });

  test("four profiles with evidence, postfix everywhere, P3 disabled", () => {
    const res = validateProfiles(out.profiles);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.profiles.map((p) => p.id)).toEqual([
      "P0-current",
      "P1-ios-bridge",
      "P2-ios-webview",
      "P3-android-bridge",
    ]);
    for (const p of res.value.profiles) {
      expect(p.postfix).toBe("Agent/alexactl");
      expect(p.evidence.length).toBeGreaterThan(0);
    }
    const p3 = res.value.profiles[3];
    expect(p3).toMatchObject({ enabled: false, inLadder: false, userAgentBase: null });
  });

  test("Routines-Version and x-amzn-TimezoneId are CONFIRMED-static", () => {
    const res = validateProfiles(out.profiles);
    if (!res.ok) throw new Error("invalid");
    const byName = new Map(res.value.headers.map((h) => [h.name, h]));
    expect(byName.get("Routines-Version")).toMatchObject({
      value: "3.0.286155",
      label: "CONFIRMED-static",
    });
    expect(byName.get("x-amzn-TimezoneId")).toMatchObject({ label: "CONFIRMED-static" });
  });

  test("deterministic: two runs are byte identical", () => {
    const a = renderProfiles(extractIdentity(real()).profiles);
    const b = renderProfiles(extractIdentity(real()).profiles);
    expect(a).toBe(b);
  });

  test("committed files match the extractor output", async () => {
    const yamlPath = join(root, "lib/alexa-client/spec/profiles.yaml");
    expect(read("lib/alexa-client/spec/profiles.yaml")).toBe(
      await pretty(renderProfiles(out.profiles), yamlPath, "yaml"),
    );
    const ids =
      out.hosts.length > 0
        ? ["P0-current", "P1-ios-bridge", "P2-ios-webview", "P3-android-bridge"]
        : [];
    const spec = read("lib/alexa-client/spec/spec.json");
    const specPath = join(root, "lib/alexa-client/spec/spec.json");
    expect(await pretty(renderSpecJson(spec, out.hosts, ids), specPath, "json")).toBe(spec);
    const parsed = JSON.parse(spec) as { specVersion: string; contentHash: unknown };
    expect(parsed.specVersion).toBe("0.0.0");
    expect(parsed.contentHash).toBeNull();
    expect(validateSpecJson(parsed).ok).toBe(true);
    expect(validateProfiles(load(read("lib/alexa-client/spec/profiles.yaml"))).ok).toBe(true);
  });

  test("no account identifiers or token shapes in the output", () => {
    const text = renderProfiles(out.profiles);
    expect(text).not.toMatch(/amzn1\.|@|Bearer|session-id|ubid/i);
  });
});

describe("identity extractor fails loudly on shape changes", () => {
  test("host table with 15 rows", () => {
    const spec = real().spec.replace("| AU | `alexa.amazon.com.au` |\n", "");
    expect(() => extractHosts(spec)).toThrow(/table has 15, expected 16/);
  });
  test("missing table", () => {
    expect(() => extractHosts("# x\n")).toThrow(/section 3 heading/);
  });
  test("duplicate host", () => {
    const spec = real().spec.replace("`alexa.amazon.com.mx`", "`alexa.amazon.com.br`");
    expect(() => extractHosts(spec)).toThrow(/duplicate host/);
  });
  test("renamed user agent constant", () => {
    const r = real();
    expect(() =>
      extractIdentity({ ...r, sources: r.sources.replace("officialUserAgent", "otherName") }),
    ).toThrow(/P1 user agent/);
  });
  test("changed Routines-Version", () => {
    const r = real();
    expect(() =>
      extractIdentity({ ...r, callsites: r.callsites.replace("`3.0.286155`", "`3.0.1`") }),
    ).toThrow(/Routines-Version/);
  });
  test("reworded timezone sentence", () => {
    const r = real();
    expect(() =>
      extractIdentity({ ...r, callsites: r.callsites.replaceAll("x-amzn-TimezoneId", "x-other") }),
    ).toThrow(/routines headers/);
  });
  test("spec.json with another shape", () => {
    expect(() => renderSpecJson("{}", [], [])).toThrow(/spec.json shape/);
  });
});
