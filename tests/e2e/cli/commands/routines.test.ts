import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { expect, test } from "@jest/globals";
import { parseJson, withSandbox } from "../../../support/sandbox.js";

test("routines list --json lists every routine with id, name and status", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const run = await sb.run(["routines", "list", "--json"]);
    expect(run.code).toBe(0);
    const routines = parseJson<Array<{ id: string; name: string | null; status: string }>>(
      run.stdout,
    );
    expect(routines.map((r) => r.name)).toEqual(["Good evening", "Say hi", "Bedtime"]);
    expect(routines.map((r) => r.status)).toEqual(["ENABLED", "DISABLED", "DISABLED"]);
    sb.expectReadOnly(run);
    sb.expectClean(run);
  });
});

test("routines export without --yes writes no file", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const file = path.join(sb.dir, "routines.json");
    const run = await sb.run(["routines", "export", file, "--json"]);
    expect(run.code).toBe(0);
    expect(parseJson<{ applied: boolean }>(run.stdout).applied).toBe(false);
    expect(() => statSync(file)).toThrow();
    sb.expectClean(run);
  });
});

test("routines export --yes writes an importable alexactl routines file", async () => {
  await withSandbox({ seed: true }, async (sb) => {
    const file = path.join(sb.dir, "routines.json");
    const run = await sb.run(["routines", "export", file, "--yes", "--json"]);
    expect(run.code).toBe(0);
    expect(parseJson(run.stdout)).toMatchObject({
      applied: true,
      count: 3,
      convertible: 2,
      notConvertible: 1,
    });
    const doc = JSON.parse(readFileSync(file, "utf8")) as {
      format: string;
      importable: boolean;
      routines: Array<{ name: string; convertible: boolean }>;
    };
    expect(doc.format).toMatch(/alexactl/);
    expect(doc.importable).toBe(true);
    expect(doc.routines.map((r) => [r.name, r.convertible])).toEqual([
      ["Good evening", true],
      ["Say hi", true],
      ["Bedtime", false],
    ]);
    sb.expectReadOnly(run);
    sb.expectClean(run);

    // The file must be accepted by the importer's own schema: a dry run reads and validates it.
    // The name exists in the mock account, so --allow-duplicate is needed to get past that guard.
    const imp = await sb.run([
      "routines",
      "import",
      file,
      "--routine",
      "Say hi",
      "--allow-duplicate",
      "--dry-run",
      "--json",
    ]);
    expect(imp.code).toBe(0);
    expect(parseJson<{ applied: boolean }>(imp.stdout).applied).toBe(false);
    sb.expectReadOnly(imp);
    sb.expectClean(imp);
  });
});
