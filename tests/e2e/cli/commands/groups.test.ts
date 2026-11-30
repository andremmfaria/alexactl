import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";

test("groups list --json parses the GraphQL answer", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["groups", "list", "--json"]);
    expect(run.code).toBe(0);
    const groups = parseJson<
      Array<{ id: string; name: string; memberIds: string[]; source: string }>
    >(run.stdout);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: "Office", source: "graphql" });
    expect(groups[0]?.memberIds).toHaveLength(1);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("groups list in human mode prints a table with one row per group", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["groups", "list"]);
    expect(run.code).toBe(0);
    expect(run.stdout).toMatch(/^id\s+name\s+members\s+source$/m);
    expect(run.stdout).toMatch(/amzn1\.alexa\.group\.00000000-0000-0000-0000-00000000000a\s+/);
    expect(run.stdout).toContain("Office");
    sb.expectClean(run);
  });
});

test("groups check on the default scenario is clean and exits 0", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["groups", "check", "--json"]);
    expect(run.code).toBe(0);
    const report = parseJson<{ groups: unknown[]; summary: { clean: boolean } }>(run.stdout);
    expect(report.groups).toHaveLength(1);
    expect(report.summary.clean).toBe(true);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});
