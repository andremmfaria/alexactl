import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { load } from "js-yaml";
import openapiTS, { astToString, type OpenAPI3 } from "openapi-typescript";
import { format, resolveConfig } from "prettier";
import { HEADER, readOperations, renderOperations, type OpenApiDoc } from "./table.ts";

// Orchestration for `npm run spec:codegen-rest`: openapi.yaml to src/generated/rest/types.ts
// (openapi-typescript, type only) and operations.ts (the table). `--check` builds in memory and
// compares with the committed files, it never writes.

const SPEC = "lib/alexa-client/spec";
const OUT = "lib/alexa-client/src/generated/rest";

export function readDeprecated(scopeYaml: string): string[] {
  const doc = load(scopeYaml) as Record<string, unknown> | null | undefined;
  const v = doc?.["deprecatedOperations"] ?? [];
  if (!Array.isArray(v) || !v.every((x): x is string => typeof x === "string")) {
    throw new Error("codegen-rest: scope.yaml deprecatedOperations must be a list of strings");
  }
  if (new Set(v).size !== v.length) throw new Error("codegen-rest: duplicate deprecatedOperations");
  return v;
}

async function pretty(root: string, text: string): Promise<string> {
  const file = join(root, OUT, "x.ts");
  const config = (await resolveConfig(file)) ?? {};
  return format(text, { ...config, parser: "typescript" });
}

export async function build(root: string): Promise<Record<string, string>> {
  const doc = load(readFileSync(join(root, SPEC, "openapi/openapi.yaml"), "utf8")) as OpenApiDoc;
  const deprecated = readDeprecated(readFileSync(join(root, SPEC, "scope.yaml"), "utf8"));
  const rows = readOperations(doc, deprecated);
  const ast = await openapiTS(doc as unknown as OpenAPI3, { alphabetize: false });
  const types = `${HEADER}\n\n${astToString(ast)}`;
  if (/^\s*import\s/m.test(types)) throw new Error("codegen-rest: types.ts must not import");
  return {
    "types.ts": await pretty(root, types),
    "operations.ts": await pretty(root, renderOperations(rows)),
  };
}

function firstDifference(a: string, b: string): string {
  const x = a.split("\n");
  const y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] !== y[i]) return `first difference at line ${i + 1}`;
  }
  return "no difference";
}

export async function run(
  rootArg: string,
  check: boolean,
): Promise<{ ok: boolean; message: string }> {
  const root = resolve(rootArg);
  const files = await build(root);
  const dir = join(root, OUT);
  if (!check) {
    mkdirSync(dir, { recursive: true });
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
    return { ok: true, message: "spec:codegen-rest ok" };
  }
  const read = (p: string): string => (existsSync(p) ? readFileSync(p, "utf8") : "");
  const bad = Object.entries(files).filter(([n, text]) => read(join(dir, n)) !== text);
  if (bad.length === 0) return { ok: true, message: "spec:codegen-rest --check: up to date" };
  return {
    ok: false,
    message: bad
      .map(([n, text]) => `stale: ${join(OUT, n)} (${firstDifference(read(join(dir, n)), text)})`)
      .join("\n"),
  };
}
