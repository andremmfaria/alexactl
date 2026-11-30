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

test("a closed stdout pipe ends the CLI quietly, with no EPIPE or stack trace", async () => {
  await withSandbox({}, async (sb) => {
    for (const args of [["--help"], ["session", "export", "--yes"]]) {
      const run = await sb.runWithClosedStdout(args);
      expect(run.code).toBe(0);
      expect(run.stderr).not.toContain("EPIPE");
      expect(run.stderr).not.toMatch(/\n\s+at /);
      expect(run.stderr).not.toContain("Unhandled");
      // session export legitimately warns on stderr before it writes the session.
      expect(run.stderr.replace(/^alexactl: WARNING: .*\n/, "")).toBe("");
    }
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
