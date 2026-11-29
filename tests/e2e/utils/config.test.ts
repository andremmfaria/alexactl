import { expect, test } from "@jest/globals";
import fs from "node:fs";
import path from "node:path";
import { parseJson, withSandbox } from "../../support/sandbox.js";

interface Report {
  checks: Array<{ name: string; status: string; detail: string }>;
}

const byName = (report: Report, name: string) => report.checks.find((c) => c.name === name);

// pass does not exist on native Windows (the backend refuses there), so this runs on Linux and macOS.
const posixTest = process.platform === "win32" ? test.skip : test;

posixTest(
  "a system config selecting pass is what doctor reports, and it is listed as loaded",
  async () => {
    await withSandbox({ seed: false }, async (sb) => {
      const system = path.join(sb.dir, "system-config.json");
      fs.writeFileSync(system, JSON.stringify({ secretBackend: "pass" }));
      const run = await sb.run(["--json", "doctor"], {
        ALEXACTL_SYSTEM_CONFIG: system,
        ALEXACTL_SECRET_BACKEND: undefined,
      });
      const report = parseJson<Report>(run.stdout);
      expect(byName(report, "secret backend")?.detail).toMatch(/^pass, entry alexactl\/session/);
      expect(byName(report, "config files")?.detail).toContain(`system ${system} (present)`);
      expect(byName(report, "config files")?.detail).toContain("(absent)");
      expect(run.requests).toEqual([]);
      sb.expectClean(run);
    });
  },
);

test("an env var overrides the system config", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const system = path.join(sb.dir, "system-config.json");
    fs.writeFileSync(system, JSON.stringify({ secretBackend: "pass" }));
    const run = await sb.run(["--json", "doctor"], { ALEXACTL_SYSTEM_CONFIG: system });
    expect(run.code).toBe(0);
    expect(byName(parseJson<Report>(run.stdout), "secret backend")?.detail).toMatch(/^file, /);
    sb.expectClean(run);
  });
});

test("an invalid system config fails doctor's config check naming the file", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const system = path.join(sb.dir, "bad-system-config.json");
    fs.writeFileSync(system, JSON.stringify({ nope: 1 }));
    const run = await sb.run(["--json", "doctor"], { ALEXACTL_SYSTEM_CONFIG: system });
    expect(run.code).toBe(1);
    const config = byName(parseJson<Report>(run.stdout), "config");
    expect(config?.status).toBe("fail");
    expect(config?.detail).toContain(system);
  });
});
