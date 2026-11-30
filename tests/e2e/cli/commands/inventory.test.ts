import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";

const ENDPOINT_2 = "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000002";

test("inventory --json lists echo devices, smart home devices and groups", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["inventory", "--json"]);
    expect(run.code).toBe(0);
    const inv = parseJson<{
      echoDevices: Array<{ id: string; name: string }>;
      smarthomeDevices: Array<{ id: string; name: string }>;
      groups: Array<{ name: string; members: number }>;
    }>(run.stdout);
    expect(inv.echoDevices.map((d) => d.id)).toEqual(["G000FAKE1", "G000FAKE2"]);
    expect(inv.echoDevices[0]?.name).toBe("Kitchen Echo");
    expect(inv.smarthomeDevices).toHaveLength(3);
    expect(inv.groups).toEqual([expect.objectContaining({ name: "Office", members: 1 })]);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("inventory stale --json flags the duplicate smart home name", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["inventory", "stale", "--json"]);
    expect(run.code).toBe(0);
    const report = parseJson<{
      scanned: number;
      findings: Array<{ id: string; name: string; signals: string[]; duplicateOf: string[] }>;
    }>(run.stdout);
    // Two candidates: the plug paired through an Echo (dms backed) is not a staleness candidate.
    expect(report.scanned).toBe(2);
    const desk = report.findings.filter((f) => f.name === "Desk Lamp");
    expect(desk).toHaveLength(2);
    for (const f of desk) expect(f.signals.join(",")).toContain("duplicate_name");
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("devices rename without --yes is a dry run and sends no write", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "rename", "G000FAKE1", "Renamed Echo", "--json"]);
    expect(run.code).toBe(0);
    expect(parseJson<{ applied: boolean }>(run.stdout).applied).toBe(false);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("devices rename --dry-run sends no write", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run([
      "devices",
      "rename",
      "G000FAKE1",
      "Renamed Echo",
      "--dry-run",
      "--json",
    ]);
    expect(run.code).toBe(0);
    expect(parseJson<{ applied: boolean }>(run.stdout).applied).toBe(false);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("devices rename --yes sends exactly one PUT to the mock", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "rename", "G000FAKE1", "Renamed Echo", "--yes", "--json"]);
    expect(run.code).toBe(0);
    expect(parseJson<{ applied: boolean; newName: string }>(run.stdout)).toMatchObject({
      applied: true,
      newName: "Renamed Echo",
    });
    const writes = run.requests.filter((r) => r.kind === "write");
    expect(writes).toHaveLength(1);
    expect(writes[0]).toMatchObject({ method: "PUT", path: "/api/devices-v2/device/G000FAKE1" });
    expect(JSON.parse(writes[0]?.body ?? "{}")).toMatchObject({ accountName: "Renamed Echo" });
    sb.expectClean(run);
  });
});

test("devices delete --dry-run previews the request and sends no write", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "delete", ENDPOINT_2, "--dry-run", "--json"]);
    expect(run.code).toBe(0);
    const out = parseJson<{ applied: boolean; request?: unknown }>(run.stdout);
    expect(out.applied).toBe(false);
    expect(out.request).toBeDefined();
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("devices delete --yes without --confirm is refused and sends no write", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "delete", ENDPOINT_2, "--yes", "--json"]);
    expect(run.code).toBe(0);
    expect(parseJson<{ applied: boolean }>(run.stdout).applied).toBe(false);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});
