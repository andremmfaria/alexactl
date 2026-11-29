import { expect } from "@jest/globals";
import { liveTest, runLive } from "../../../support/live.js";

liveTest("live: doctor --online probes the real account read only", async () => {
  const run = await runLive(["--json", "doctor", "--online"]);
  expect(run.stderr).not.toMatch(/Traceback|ECONNREFUSED/);
  const report = JSON.parse(run.stdout) as { checks: Array<{ name: string; status: string }> };
  const online = report.checks.filter((c) => c.name.startsWith("online:"));
  expect(online.length).toBeGreaterThanOrEqual(3);
  for (const check of online) expect(["ok", "warn"]).toContain(check.status);
});
