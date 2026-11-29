import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";

interface Report {
  online: boolean;
  ok: boolean;
  checks: Array<{ name: string; status: string; detail: string }>;
}

const byName = (report: Report, prefix: string) =>
  report.checks.find((c) => c.name.startsWith(prefix));

test("doctor offline reports the file backend, key file source and a present session", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["--json", "doctor"]);
    expect(run.code).toBe(0);
    const report = parseJson<Report>(run.stdout);
    expect(report.online).toBe(false);
    expect(report.ok).toBe(true);
    expect(byName(report, "secret backend")).toMatchObject({ status: "ok" });
    expect(byName(report, "secret backend")?.detail).toMatch(/^file, .*session\.enc$/);
    expect(byName(report, "key source")).toMatchObject({ status: "ok" });
    expect(byName(report, "key source")?.detail).toContain("key file (");
    expect(byName(report, "session present")).toMatchObject({ status: "ok" });
    expect(byName(report, "session region")).toMatchObject({
      status: "ok",
      detail: "amazon.co.uk",
    });
    expect(byName(report, "online: inventory")?.status).toBe("skipped");
    // Offline means offline: not one request, not even to the mock.
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("doctor --online probes inventory, groups and routines against the mock", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["--json", "doctor", "--online"]);
    expect(run.code).toBe(0);
    const report = parseJson<Report>(run.stdout);
    expect(report.online).toBe(true);
    expect(report.ok).toBe(true);
    expect(byName(report, "online: inventory")).toMatchObject({ status: "ok" });
    expect(byName(report, "online: inventory")?.detail).toContain("2 echo, 3 smart home");
    expect(byName(report, "online: groups")).toMatchObject({ status: "ok", detail: "1 group(s)" });
    expect(byName(report, "online: routines")).toMatchObject({
      status: "ok",
      detail: "3 routine(s)",
    });
    expect(run.requests.length).toBeGreaterThan(0);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("doctor without a session fails the session check and exits 1", async () => {
  await withSandbox({ seed: false, keyOnly: true }, async (sb) => {
    const run = await sb.run(["--json", "doctor"]);
    expect(run.code).toBe(1);
    const report = parseJson<Report>(run.stdout);
    expect(report.ok).toBe(false);
    expect(byName(report, "session present")).toMatchObject({ status: "fail" });
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});
