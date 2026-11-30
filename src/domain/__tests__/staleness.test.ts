import { expect, test } from "@jest/globals";
import { findStaleDevices, normaliseName, sourceOf } from "../staleness.js";
import { parseEndpoints } from "../../gateway/wire/smartHomeEndpoints.js";
import { endpointsV2Fixture } from "../../gateway/wire/__fixtures__/endpoints.js";
import type { Device, Reachability } from "../../utils/types.js";

function dev(
  id: string,
  name: string,
  extra: {
    reachability?: Reachability;
    manufacturer?: string;
    enablement?: string;
    applianceId?: string;
    dms?: boolean;
    kind?: "echo" | "smarthome";
  } = {},
): Device {
  return {
    kind: extra.kind ?? "smarthome",
    id,
    name,
    type: "LIGHT",
    reachability: extra.reachability ?? "unknown",
    groups: [],
    smarthome: {
      endpointId: id,
      applianceId: extra.applianceId,
      manufacturerName: extra.manufacturer ?? "Acme",
      connectedVia: undefined,
      enablement: extra.enablement ?? "ENABLED",
      modelName: undefined,
      dmsBacked: extra.dms ?? false,
    },
  };
}

test("names are normalised for matching", () => {
  expect(normaliseName("  Desk   LAMP! ")).toBe("desk lamp");
  expect(normaliseName("Désk-Lamp")).toBe("desk lamp");
  expect(normaliseName(undefined)).toBe("");
});

test("applianceId prefixes classify the source but are only context", () => {
  expect(sourceOf("SKILL_abc")).toBe("skill");
  expect(sourceOf("AAA_abc")).toBe("matter");
  expect(sourceOf("xyz")).toBe("other");
  expect(sourceOf(undefined)).toBe("other");
});

test("same name and manufacturer plus unreachable are two independent signals: likely", () => {
  const report = findStaleDevices([
    dev("a", "Desk Lamp", { reachability: "offline", applianceId: "SKILL_x" }),
    dev("b", "desk lamp", { reachability: "online" }),
  ]);
  const a = report.findings.find((f) => f.id === "a")!;
  expect(a.confidence).toBe("likely");
  expect(a.signals).toEqual(["unreachable", "duplicate_name", "duplicate_name_and_manufacturer"]);
  expect(a.source).toBe("skill");
  expect(a.duplicateOf).toEqual(["b"]);
  expect(a.reasons.length).toBeGreaterThanOrEqual(2);
  expect(report.findings.find((f) => f.id === "b")!.confidence).toBe("possible");
});

test("a name match alone is only possible, never likely", () => {
  const report = findStaleDevices([dev("a", "Lamp"), dev("b", "Lamp", { manufacturer: "Other" })]);
  expect(report.findings.map((f) => f.confidence)).toEqual(["possible", "possible"]);
  expect(report.findings[0]!.signals).toEqual(["duplicate_name"]);
});

test("unknown reachability produces no unreachable signal", () => {
  const report = findStaleDevices([dev("a", "Solo", { reachability: "unknown" })]);
  expect(report.findings).toEqual([]);
});

test("DISABLED_BY_CUSTOMER is information, not staleness", () => {
  const report = findStaleDevices([
    dev("a", "Fan", { enablement: "DISABLED_BY_CUSTOMER", reachability: "offline" }),
  ]);
  expect(report.findings[0]!.confidence).toBe("info");
  expect(report.findings[0]!.reasons.join(" ")).toMatch(/user choice/);
});

test("echo devices and DMS-backed endpoints are never candidates", () => {
  const report = findStaleDevices([
    dev("e1", "Echo", { kind: "echo", reachability: "offline" }),
    dev("d1", "Plug", { dms: true, reachability: "offline" }),
    dev("d2", "Plug", { dms: true }),
  ]);
  expect(report.scanned).toBe(0);
  expect(report.findings).toEqual([]);
  expect(report.warnings[0]).toMatch(/proves nothing/);
});

test("the report is capped and warns when most devices are flagged", () => {
  const many = Array.from({ length: 12 }, (_, i) => dev(`d${i}`, "Same"));
  const report = findStaleDevices(many, { maxFindings: 5 });
  expect(report.findings).toHaveLength(5);
  expect(report.capped).toBe(true);
  expect(report.warnings.join(" ")).toMatch(/cut to the first 5 of 12/);
  expect(report.warnings.join(" ")).toMatch(/More than half/);
});

test("runs over the unverified V2 fixture", () => {
  const report = findStaleDevices(parseEndpoints(endpointsV2Fixture, "x"));
  expect(report.scanned).toBe(2); // the third fixture endpoint is DMS backed
  expect(report.findings.map((f) => [f.id.slice(-1), f.confidence])).toEqual([
    ["1", "possible"],
    ["2", "info"],
  ]);
});

test("the module is pure: it takes devices and returns data", () => {
  const input = [dev("a", "X")];
  const copy = JSON.stringify(input);
  findStaleDevices(input);
  expect(JSON.stringify(input)).toBe(copy);
});
