import { expect, test } from "@jest/globals";
import { readFileSync } from "node:fs";
import path from "node:path";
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
      smarthomeDevices: Array<{ reachability: string; groups: string[] }>;
      groups: Array<{ members: number }>;
    }>(run.stdout);
    expect(inv.echoDevices).toHaveLength(17);
    expect(inv.smarthomeDevices).toHaveLength(11);
    expect(inv.smarthomeDevices.every((d) => d.reachability === "online")).toBe(true);
    expect(inv.groups).toHaveLength(7);
    expect(inv.groups.map((g) => g.members)).toEqual([1, 4, 3, 4, 2, 15, 4]);
    const echoes = (inv.echoDevices as Array<{ type: string; appDevice: boolean }>) ?? [];
    expect(echoes.filter((d) => d.appDevice).map((d) => d.type)).toEqual(["VOX", "VOX"]);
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
    expect(by("online: group integrity")).toMatchObject({ status: "warn" });
    expect(by("online: group integrity")?.detail).toContain("28 dangling");
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("groups check on the recorded account flags the orphan among the sampled-out members, exits 1 and sends no write", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["groups", "check", "--probe", "--json"], RECORDED);
    expect(run.code).toBe(1);
    const report = parseJson<{
      groups: Array<{ id: string; dangling: string[]; duplicates: string[]; unresolved: string[] }>;
      summary: { groups: number; danglingMembers: number; clean: boolean };
      probes: Array<{ id: string; result: string }>;
    }>(run.stdout);
    expect(report.groups).toHaveLength(7);
    // The recorded endpoints are a sample of 11 of 96, so 28 of the 33 members are dangling here;
    // only 0901 is a genuine orphan (a member id that is not in the full inventory either).
    expect(report.summary).toMatchObject({ groups: 7, danglingMembers: 28, clean: false });
    const all = report.groups.flatMap((g) => g.dangling);
    expect(all).toContain("amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000901");
    expect(report.probes.map((p) => p.id)).toEqual(all);
    expect(report.probes.every((p) => p.result === "unsupported")).toBe(true);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("groups check in human mode prints the table and the exit 1 note", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["groups", "check"], RECORDED);
    expect(run.code).toBe(1);
    expect(run.stdout).toMatch(
      /^id\s+name\s+members\s+dangling\s+duplicates\s+unresolved\s+empty$/m,
    );
    expect(run.stdout).toContain("Findings exist (exit code 1).");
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

test("routines export --yes on the recorded account converts all 12 and the file imports as a dry run", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const file = path.join(sb.dir, "routines.json");
    const run = await sb.run(["routines", "export", file, "--yes", "--json"], RECORDED);
    expect(run.code).toBe(0);
    expect(parseJson(run.stdout)).toMatchObject({
      applied: true,
      count: 12,
      convertible: 12,
      notConvertible: 0,
    });
    const doc = JSON.parse(readFileSync(file, "utf8")) as {
      routines: Array<{ sourceId: string; convertible: boolean }>;
    };
    expect(doc.routines.every((r) => r.convertible)).toBe(true);
    sb.expectReadOnly(run);
    sb.expectClean(run);

    const imp = await sb.run(
      [
        "routines",
        "import",
        file,
        "--routine",
        doc.routines[0]!.sourceId,
        "--allow-duplicate",
        "--dry-run",
        "--json",
      ],
      RECORDED,
    );
    expect(imp.code).toBe(0);
    expect(parseJson<{ applied: boolean }>(imp.stdout).applied).toBe(false);
    sb.expectReadOnly(imp);
    sb.expectClean(imp);
  });
});

test("every exported recorded routine passes the import dry run, sensitive scan included", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const file = path.join(sb.dir, "routines.json");
    const exp = await sb.run(["routines", "export", file, "--yes", "--json"], RECORDED);
    expect(exp.code).toBe(0);
    const doc = JSON.parse(readFileSync(file, "utf8")) as { routines: Array<{ sourceId: string }> };
    expect(doc.routines).toHaveLength(12);
    for (const { sourceId } of doc.routines) {
      const imp = await sb.run(
        [
          "routines",
          "import",
          file,
          "--routine",
          sourceId,
          "--allow-duplicate",
          "--dry-run",
          "--json",
        ],
        RECORDED,
      );
      expect([sourceId, imp.code]).toEqual([sourceId, 0]);
      sb.expectReadOnly(imp);
    }
    sb.expectClean(exp);
  });
});

test("inventory on the recorded account prints one aligned table per kind (snapshot)", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["inventory"], RECORDED);
    expect(run.code).toBe(0);
    // Not a TTY: no truncation and no escape codes.
    expect(run.stdout).not.toContain("\u001b");
    expect(run.stdout).not.toContain("\u2026");
    expect(run.stdout).toMatchSnapshot();
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("inventory --wide matches the plain output when stdout is not a terminal", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const plain = await sb.run(["inventory"], RECORDED);
    const wide = await sb.run(["--wide", "inventory"], RECORDED);
    expect(wide.code).toBe(0);
    expect(wide.stdout).toBe(plain.stdout);
  });
});

test("devices show on the recorded account prints the Echo detail fields", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["devices", "show", "ECHO-SERIAL-1"], RECORDED);
    expect(run.code).toBe(0);
    expect(run.stdout).toMatch(/device type code\s+A3C9PE6TNYLTCH/);
    expect(run.stdout).toMatch(/software version\s+version-2/);
    expect(run.stdout).toMatch(/capabilities\s+APPLE_MUSIC/);
    const json = await sb.run(["--json", "devices", "show", "ECHO-SERIAL-1"], RECORDED);
    const detail = parseJson<{ device: { echo: { deviceType: string } }; groups: unknown[] }>(
      json.stdout,
    );
    expect(detail.device.echo.deviceType).toBe("A3C9PE6TNYLTCH");
    const dup = await sb.run(["devices", "show", "echo-8"], RECORDED);
    expect(dup.code).not.toBe(0);
    expect(dup.stderr).toMatch(/devices are named "echo-8"/);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});
