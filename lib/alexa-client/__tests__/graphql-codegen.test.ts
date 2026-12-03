import { spawnSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, test } from "@jest/globals";
import { Kind, parse, print } from "graphql";
import * as generated from "../src/generated/graphql/graphql.js";

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const opsDir = join(pkgDir, "spec", "graphql", "operations");
const typesText = readFileSync(join(pkgDir, "src/generated/graphql/graphql.ts"), "utf8");
const files = readdirSync(opsDir)
  .filter((f) => f.endsWith(".graphql"))
  .sort();

function describeOperation(file: string): { name: string; kind: string; text: string } {
  const text = readFileSync(join(opsDir, file), "utf8");
  const def = parse(text).definitions[0];
  if (def?.kind !== Kind.OPERATION_DEFINITION || !def.name)
    throw new Error(`${file}: no named operation`);
  return { name: def.name.value, kind: def.operation, text };
}

const ops = files.map(describeOperation);
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

describe("generated GraphQL types and documents (T3.1)", () => {
  test("one operation per seeded file, 17 in total", () => {
    expect(ops).toHaveLength(17);
  });

  test.each(ops)("$name has result and variable types", ({ name, kind }) => {
    const suffix = cap(kind);
    expect(typesText).toContain(`export type ${cap(name)}${suffix}Variables = `);
    expect(typesText).toContain(`export type ${cap(name)}${suffix} = `);
  });

  test.each(ops)(
    "$name document carries the source text (modulo layout and comments)",
    ({ name, text }) => {
      const doc = (generated as unknown as Record<string, unknown>)[`${cap(name)}Document`];
      expect(doc).toBeInstanceOf(generated.TypedDocumentString);
      expect(print(parse(String(doc)))).toBe(print(parse(text)));
    },
  );

  test("custom scalars are unknown, never any", () => {
    expect(typesText).not.toMatch(/: any\b/);
    expect(typesText).toContain(
      "ForgetEndpointMutationVariables = Exact<{\n  endpointId: unknown;",
    );
  });
});

describe("built output", () => {
  const out = mkdtempSync(join(tmpdir(), "alexa-client-dist-"));
  afterAll(() => rmSync(out, { recursive: true, force: true }));

  test("does not import graphql at runtime", () => {
    const tsc = join(dirname(fileURLToPath(import.meta.resolve("typescript"))), "tsc.js");
    const res = spawnSync(
      process.execPath,
      [tsc, "-p", join(pkgDir, "tsconfig.build.json"), "--outDir", out],
      { encoding: "utf8" },
    );
    expect(res.stdout + res.stderr).toBe("");
    const js = (readdirSync(out, { recursive: true }) as string[]).filter((f) => f.endsWith(".js"));
    expect(js.length).toBeGreaterThan(0);
    for (const f of js) {
      expect(readFileSync(join(out, f), "utf8")).not.toMatch(
        /(from\s+|import\s*\(\s*|require\(\s*)["']graphql["']/,
      );
    }
  }, 120000);
});
