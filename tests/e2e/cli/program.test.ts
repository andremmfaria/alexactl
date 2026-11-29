import { expect, test } from "@jest/globals";
import { withSandbox } from "../../support/sandbox.js";

test("--version prints the package version and nothing else", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const run = await sb.run(["--version"]);
    expect(run.code).toBe(0);
    expect(run.stdout.trim()).toMatch(/^\d+\.\d+\.\d+$/);
    expect(run.stderr).toBe("");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("--help lists the session and doctor commands", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const run = await sb.run(["--help"]);
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("session");
    expect(run.stdout).toContain("doctor");
    expect(run.requests).toEqual([]);
  });
});
