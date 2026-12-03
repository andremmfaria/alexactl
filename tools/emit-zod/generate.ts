import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSchema } from "graphql";
import { load } from "js-yaml";
import { format, resolveConfig } from "prettier";
import { HEADER, emitModule, type EmitOp } from "./emit.ts";
import { fromGraphql, fromJson, type Shape } from "./shape.ts";

// Orchestration for `npm run spec:emit-zod`: reads the generated-from inputs, runs the emitter
// (emit.ts, the policy) and writes src/generated/validators/{graphql,rest,index}.ts. `--check`
// builds in memory and compares with the committed files, it never writes.

const SPEC = "lib/alexa-client/spec";
const OUT = "lib/alexa-client/src/generated/validators";
const VERBS = ["get", "post", "put", "delete"] as const;

type Json = Parameters<typeof fromJson>[0];
interface OpenApi {
  paths?: Record<string, Record<string, unknown>>;
  components?: { schemas?: Record<string, Json> };
}
interface RestOp {
  operationId: string;
  responses?: Record<string, { content?: Record<string, { schema?: Json }> }>;
}

export interface Inputs {
  sdl: string;
  documents: readonly string[];
  openapi: OpenApi;
  /** operation id to requiredPaths, from operations.yaml only. */
  required: Readonly<Record<string, readonly string[]>>;
}

// Validators are named after the operation: <Op>ResultSchema (GraphQL), <id>ResponseSchema (REST).
export function emitOps(inp: Inputs): { graphql: EmitOp[]; rest: EmitOp[] } {
  const used = new Set<string>();
  const take = (id: string): readonly string[] => {
    used.add(id);
    return inp.required[id] ?? [];
  };
  const schema = buildSchema(inp.sdl);
  const graphql: EmitOp[] = [];
  for (const source of inp.documents) {
    const r = fromGraphql(schema, source);
    if (r) graphql.push({ name: `${r.name}ResultSchema`, shape: r.shape, required: take(r.name) });
  }
  const rest: EmitOp[] = [];
  const comps = inp.openapi.components?.schemas ?? {};
  for (const item of Object.values(inp.openapi.paths ?? {})) {
    for (const verb of VERBS) {
      const op = item[verb] as RestOp | undefined;
      if (!op) continue;
      const ok = Object.entries(op.responses ?? {}).find(([code]) => code.startsWith("2"));
      const body = ok?.[1].content?.["application/json"]?.schema;
      const shape: Shape = body ? fromJson(body, comps, op.operationId) : { k: "any" };
      rest.push({ name: `${op.operationId}ResponseSchema`, shape, required: take(op.operationId) });
    }
  }
  for (const [id, paths] of Object.entries(inp.required)) {
    if (paths.length > 0 && !used.has(id))
      throw new Error(`emit-zod: requiredPaths for unknown operation ${id}`);
  }
  return { graphql, rest };
}

export async function emitFiles(
  inp: Inputs,
  pretty: (text: string) => Promise<string>,
): Promise<Record<string, string>> {
  const { graphql, rest } = emitOps(inp);
  const index = `${HEADER}\n\nexport * from "./graphql.js";\nexport * from "./rest.js";\n`;
  const files = {
    "graphql.ts": emitModule(graphql),
    "rest.ts": emitModule(rest),
    "index.ts": index,
  };
  return Object.fromEntries(
    await Promise.all(Object.entries(files).map(async ([n, t]) => [n, await pretty(t)] as const)),
  );
}

export function readInputs(root: string): Inputs {
  const spec = join(root, SPEC);
  const dir = join(spec, "graphql/operations");
  const ops = load(readFileSync(join(spec, "operations.yaml"), "utf8")) as {
    operations?: { id: string; requiredPaths?: string[] }[];
  };
  return {
    sdl: readFileSync(join(spec, "graphql/schema.reconstructed.graphql"), "utf8"),
    documents: readdirSync(dir)
      .filter((f) => f.endsWith(".graphql"))
      .sort()
      .map((f) => readFileSync(join(dir, f), "utf8")),
    openapi: load(readFileSync(join(spec, "openapi/openapi.yaml"), "utf8")) as OpenApi,
    required: Object.fromEntries((ops.operations ?? []).map((o) => [o.id, o.requiredPaths ?? []])),
  };
}

export async function build(root: string): Promise<Record<string, string>> {
  const config = (await resolveConfig(join(root, OUT, "x.ts"))) ?? {};
  return emitFiles(readInputs(root), (t) => format(t, { ...config, parser: "typescript" }));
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
    return { ok: true, message: "spec:emit-zod ok" };
  }
  const read = (p: string): string => (existsSync(p) ? readFileSync(p, "utf8") : "");
  const bad = Object.entries(files).filter(([n, text]) => read(join(dir, n)) !== text);
  if (bad.length === 0) return { ok: true, message: "spec:emit-zod --check: up to date" };
  return {
    ok: false,
    message: bad
      .map(([n, text]) => `stale: ${join(OUT, n)} (${firstDifference(read(join(dir, n)), text)})`)
      .join("\n"),
  };
}
