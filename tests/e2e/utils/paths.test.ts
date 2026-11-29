import { expect, test } from "@jest/globals";
import { withSandbox } from "../../support/sandbox.js";

test("a relative ALEXACTL_CONFIG_DIR exits 7 with a message and no network", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const run = await sb.run(["doctor"], { ALEXACTL_CONFIG_DIR: "relative/config" });
    expect(run.code).toBe(7);
    expect(run.stderr).toContain("ALEXACTL_CONFIG_DIR must be an absolute path");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("the config dir override decides where the session is read from", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["--json", "doctor"]);
    expect(run.code).toBe(0);
    expect(run.stdout).toContain(sb.configDir.replace(/\\/g, "\\\\"));
    sb.expectClean(run);
  });
});
