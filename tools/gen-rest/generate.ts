import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { loadScope } from "../extract/scope.ts";
import { generateCatalog, type CatalogInputOp, type CatalogResult } from "./catalog.ts";
import { parseModeled, type ModeledOp } from "./modeled.ts";

// Orchestration for `npm run spec:gen-rest`: catalog.generated.tsp from the committed extractor
// output, then `tsp compile` to spec/openapi/openapi.yaml. `--check` does the same in a temp tree
// and compares, it never writes into the spec.

const SPEC = "lib/alexa-client/spec";

export interface Generated {
  catalog: CatalogResult;
  modeled: ModeledOp[];
}

export function readModeled(root: string): ModeledOp[] {
  const dir = join(root, SPEC, "rest/modeled");
  return readdirSync(dir)
    .filter((f) => f.endsWith(".tsp"))
    .sort()
    .flatMap((f) => parseModeled(readFileSync(join(dir, f), "utf8")));
}

export function generate(root: string): Generated {
  const scope = loadScope(readFileSync(join(root, SPEC, "scope.yaml"), "utf8"));
  const doc = JSON.parse(readFileSync(join(root, SPEC, "extracted/callsites.json"), "utf8")) as {
    scopedFamilies: string[];
    operations: CatalogInputOp[];
  };
  if (doc.scopedFamilies.join(",") !== scope.restFamilies.join(",")) {
    throw new Error("gen-rest: callsites.json families differ from scope.yaml, run spec:extract");
  }
  if (doc.operations.length !== scope.restCatalogCount) {
    throw new Error(
      `gen-rest: callsites.json has ${doc.operations.length} scoped rows, scope.yaml asserts ${scope.restCatalogCount}`,
    );
  }
  const modeled = readModeled(root);
  const catalog = generateCatalog(doc.operations, modeled);
  if (catalog.emitted.length + catalog.skipped.length !== scope.restCatalogCount) {
    throw new Error("gen-rest: emitted + skipped != scoped rows");
  }
  return { catalog, modeled };
}

// Runs the TypeSpec compiler on `restDir` and writes openapi.yaml into `outDir`.
export function compile(root: string, restDir: string, outDir: string): void {
  const tsp = join(root, "node_modules/@typespec/compiler/cmd/tsp.js");
  if (!existsSync(tsp))
    throw new Error("gen-rest: @typespec/compiler is not installed, run npm ci");
  const r = spawnSync(
    process.execPath,
    [tsp, "compile", restDir, "--option", `@typespec/openapi3.emitter-output-dir=${outDir}`],
    { cwd: restDir, encoding: "utf8" },
  );
  if (r.status !== 0) {
    throw new Error(`gen-rest: tsp compile failed\n${r.stdout}${r.stderr}`);
  }
}

// Builds the full output set in `dir` (a copy of spec/rest plus the compiled openapi) and returns
// the two generated files as text.
export function build(root: string, dir: string): { catalog: string; openapi: string } {
  const restSrc = join(root, SPEC, "rest");
  const restDir = join(dir, "rest");
  cpSync(restSrc, restDir, { recursive: true });
  // The compiler resolves @typespec/* packages by walking up from the project dir.
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  const { catalog } = generate(root);
  writeFileSync(join(restDir, "catalog.generated.tsp"), catalog.text);
  const outDir = join(dir, "openapi");
  compile(root, restDir, outDir);
  return { catalog: catalog.text, openapi: readFileSync(join(outDir, "openapi.yaml"), "utf8") };
}

function firstDifference(a: string, b: string): string {
  const x = a.split("\n");
  const y = b.split("\n");
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if (x[i] !== y[i]) return `first difference at line ${i + 1}`;
  }
  return "no difference";
}

export function run(rootArg: string, check: boolean): { ok: boolean; message: string } {
  const root = resolve(rootArg);
  const tmp = mkdtempSync(join(tmpdir(), "gen-rest-"));
  try {
    const built = build(root, tmp);
    const catalogPath = join(root, SPEC, "rest/catalog.generated.tsp");
    const openapiPath = join(root, SPEC, "openapi/openapi.yaml");
    if (!check) {
      mkdirSync(join(root, SPEC, "openapi"), { recursive: true });
      writeFileSync(catalogPath, built.catalog);
      writeFileSync(openapiPath, built.openapi);
      return { ok: true, message: "spec:gen-rest ok" };
    }
    const read = (p: string): string => (existsSync(p) ? readFileSync(p, "utf8") : "");
    const files: [string, string][] = [
      [catalogPath, built.catalog],
      [openapiPath, built.openapi],
    ];
    const bad = files.filter(([p, text]) => read(p) !== text);
    if (bad.length === 0) return { ok: true, message: "spec:gen-rest --check: up to date" };
    return {
      ok: false,
      message: bad.map(([p, text]) => `stale: ${p} (${firstDifference(read(p), text)})`).join("\n"),
    };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}
