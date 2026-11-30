import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";

// Runs the read commands against the redacted recordings of one real account
// (tests/support/fixtures/recorded) instead of the hand-written scenarios.
const RECORDED = { ALEXACTL_E2E_FIXTURES: "recorded" };

test("inventory --json on the recorded account: 17 echo, 11 sampled smart home endpoints, 7 groups", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["inventory", "--json"], RECORDED);
    expect(run.code).toBe(0);
    const inv = parseJson<{
      echoDevices: unknown[];
      smarthomeDevices: Array<{ reachability: string; room: unknown }>;
      groups: Array<{ members: number }>;
    }>(run.stdout);
    expect(inv.echoDevices).toHaveLength(17);
    expect(inv.smarthomeDevices).toHaveLength(11);
    expect(inv.smarthomeDevices.every((d) => d.reachability === "online")).toBe(true);
    expect(inv.groups).toHaveLength(7);
    expect(inv.groups.map((g) => g.members)).toEqual([1, 4, 3, 4, 2, 15, 4]);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("doctor --online on the recorded account reports every probe ok", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["--json", "doctor", "--online"], RECORDED);
    expect(run.code).toBe(0);
    const report = parseJson<{ checks: Array<{ name: string; status: string; detail?: string }> }>(
      run.stdout,
    );
    const by = (name: string) => report.checks.find((c) => c.name.startsWith(name));
    expect(by("online: inventory")).toMatchObject({ status: "ok" });
    expect(by("online: inventory")?.detail).toContain("17 echo, 11 smart home");
    expect(by("online: groups")).toMatchObject({ status: "ok", detail: "7 group(s)" });
    expect(by("online: routines")).toMatchObject({ status: "ok", detail: "12 routine(s)" });
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("routines list --json on the recorded account lists all 12", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["routines", "list", "--json"], RECORDED);
    expect(run.code).toBe(0);
    const routines = parseJson<Array<{ name: string; status: string }>>(run.stdout);
    expect(routines).toHaveLength(12);
    expect(routines.filter((r) => r.status === "DISABLED")).toHaveLength(3);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});
