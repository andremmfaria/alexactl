import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";

test("login check reports a stored session without printing its contents", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["--json", "login", "check"]);
    expect(run.code).toBe(0);
    const result = parseJson<{ present: boolean; capturedAt: string | null }>(run.stdout);
    expect(result.present).toBe(true);
    expect(result.capturedAt).not.toBeNull();
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("login check without a session exits 1 and says so", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const run = await sb.run(["login", "check"]);
    expect(run.code).toBe(1);
    expect(run.stdout).toContain("No session found");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});

test("a read command without a session exits 2 (auth expired) and sends nothing", async () => {
  await withSandbox({ seed: false }, async (sb) => {
    const run = await sb.run(["inventory", "--json"]);
    expect(run.code).toBe(2);
    expect(run.stderr).toContain("hint:");
    expect(run.requests).toEqual([]);
    sb.expectClean(run);
  });
});
