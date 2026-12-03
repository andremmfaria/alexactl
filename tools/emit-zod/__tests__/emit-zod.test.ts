import { cpSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { runInNewContext } from "node:vm";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "@jest/globals";
import { z } from "zod";
import ts from "typescript";
import * as real from "../../../lib/alexa-client/src/generated/validators/index.ts";
import { restOperationTable } from "../../../lib/alexa-client/src/generated/rest/operations.ts";
import { emitModule } from "../emit.ts";
import { build, readInputs, run } from "../generate.ts";
import { fromGraphql } from "../shape.ts";
import { buildSchema } from "graphql";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), "fixture");

// Evaluate a generated module (TypeScript text) against the real zod, no files written.
function load(text: string): Record<string, z.ZodType> {
  const js = ts.transpileModule(text, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports: Record<string, z.ZodType> = {};
  const fn = runInNewContext(`(function (require, exports) {${js}\n})`) as (
    ...a: unknown[]
  ) => void;
  fn(() => ({ z }), exports);
  return exports;
}

const ok = (s: z.ZodType | undefined, v: unknown): boolean => s?.safeParse(v).success === true;

describe("snapshot on the fixture spec", () => {
  test("emitter output", async () => {
    const files = await build(FIXTURE);
    expect(Object.keys(files)).toEqual(["graphql.ts", "rest.ts", "index.ts"]);
    expect(files).toMatchSnapshot();
  });
});

describe("tolerant policy (fixture, required paths from its operations.yaml)", () => {
  test("graphql validators", async () => {
    const m = load((await build(FIXTURE))["graphql.ts"] ?? "");
    const list = m["listWidgetsResultSchema"];
    const good = { widgets: { total: 1, items: [{ id: "a", kind: "LAMP", brightness: 3 }] } };
    expect(ok(list, good)).toBe(true);
    // extra field passes, at the root, in an object and in an element
    expect(ok(list, { x: 1, widgets: { y: 2, items: [{ id: "a", z: 3, kind: "LAMP" }] } })).toBe(
      true,
    );
    // a missing non-required field passes
    expect(ok(list, { widgets: { items: [{ id: "a" }] } })).toBe(true);
    // a missing required path fails (leaf, null leaf, null element, missing parent, missing root)
    expect(ok(list, { widgets: { items: [{ kind: "LAMP" }] } })).toBe(false);
    expect(ok(list, { widgets: { items: [{ id: null }] } })).toBe(false);
    expect(ok(list, { widgets: { items: [null] } })).toBe(false);
    expect(ok(list, { widgets: {} })).toBe(false);
    expect(ok(list, {})).toBe(false);
    // an unknown enum string passes, a wrong leaf type does not
    expect(ok(list, { widgets: { items: [{ id: "a", kind: "HOVERCRAFT" }] } })).toBe(true);
    expect(ok(list, { widgets: { items: [{ id: "a", kind: 7 }] } })).toBe(false);
    // an unknown inline fragment type is kept with its __typename and its unknown fields
    const unknown = { id: "a", __typename: "Toaster", heat: 9 };
    const out = list?.safeParse({ widgets: { items: [unknown] } });
    expect(out?.success).toBe(true);
    expect((out?.data as { widgets: { items: unknown[] } }).widgets.items[0]).toEqual(unknown);
    // an operation without required paths accepts an empty answer, null and one object or a list
    const dev = m["getDeviceResultSchema"];
    for (const v of [{}, null, undefined, { device: { id: "d", name: { any: true } } }]) {
      expect(ok(dev, v)).toBe(true);
    }
    expect(ok(dev, { device: [{ id: "a" }, null] })).toBe(true);
  });

  test("KNOWN list for the enum", async () => {
    const m = load((await build(FIXTURE))["graphql.ts"] ?? "");
    expect(m["KNOWN_Kind"]).toEqual(["LAMP", "PLUG"]);
  });

  test("rest validators", async () => {
    const m = load((await build(FIXTURE))["rest.ts"] ?? "");
    const thing = m["GetThingResponseSchema"];
    expect(ok(thing, { id: "t", owner: { name: "n" }, extra: true, state: "BROKEN" })).toBe(true);
    expect(ok(thing, { id: "t", owner: { name: "n" } })).toBe(true);
    expect(ok(thing, { owner: { name: "n" } })).toBe(false);
    expect(ok(thing, { id: "t", owner: {} })).toBe(false);
    expect(ok(thing, { id: "t" })).toBe(false);
    expect(m["KNOWN_GetThing_state"]).toEqual(["ON", "OFF"]);
    // unknown bodies and responses without a body are permissive
    for (const name of ["ListUnknownResponseSchema", "DeleteThingResponseSchema"]) {
      for (const v of [undefined, null, 1, "x", [], { any: 1 }]) expect(ok(m[name], v)).toBe(true);
    }
  });
});

describe("required paths come only from operations.yaml", () => {
  test("a path that does not resolve is an error, not a silent no-op", () => {
    const shape = fromGraphql(buildSchema("type Query { a: String }"), "query q { a }")?.shape;
    expect(shape).toBeDefined();
    if (!shape) return;
    expect(() => emitModule([{ name: "qResultSchema", shape, required: ["b"] }])).toThrow(
      /does not resolve/,
    );
    expect(() => emitModule([{ name: "qResultSchema", shape, required: ["a"] }])).not.toThrow();
  });

  test("a maybe object path may be written with or without []", () => {
    const sdl = buildSchema("type Query { a: A } type A { b: B } type B { c: String }");
    const shape = fromGraphql(sdl, "query q { a { b { c } } }")?.shape;
    if (!shape) throw new Error("no shape");
    const text = (p: string): string =>
      emitModule([{ name: "qResultSchema", shape, required: [p] }]);
    expect(text("a.b.c")).toBe(text("a[].b[].c"));
    expect(text("a.b.c")).not.toBe(text("a"));
  });

  test("a required unknown (Unverified) leaf must be present and not null", () => {
    const sdl = buildSchema("scalar Unverified type Query { a: Unverified }");
    const shape = fromGraphql(sdl, "query q { a }")?.shape;
    if (!shape) throw new Error("no shape");
    const m = load(emitModule([{ name: "qResultSchema", shape, required: ["a"] }]));
    expect([{}, { a: null }, null].map((v) => ok(m["qResultSchema"], v))).toEqual([
      false,
      false,
      false,
    ]);
    expect([{ a: 0 }, { a: {}, b: 1 }].map((v) => ok(m["qResultSchema"], v))).toEqual([true, true]);
  });

  test("requiredPaths for an operation that does not exist are an error", () => {
    const inp = readInputs(FIXTURE);
    inp.required = { ...inp.required, nope: ["a"] };
    return expect(emitOnly(inp)).rejects.toThrow(/unknown operation nope/);
  });

  test("the real operations.yaml has no requiredPaths yet (T5.6 adds them from live fixtures)", () => {
    const inp = readInputs(ROOT);
    expect(Object.values(inp.required).every((p) => p.length === 0)).toBe(true);
    expect(Object.keys(inp.required).length).toBeGreaterThan(0);
  });
});

async function emitOnly(inp: ReturnType<typeof readInputs>): Promise<void> {
  const { emitFiles } = await import("../generate.ts");
  await emitFiles(inp, (t) => Promise.resolve(t));
}

describe("generated validators in the library", () => {
  test("every REST table responseValidator resolves to an export", () => {
    const names = restOperationTable.map((r) => r.responseValidator);
    expect(names.length).toBeGreaterThan(80);
    for (const n of names) expect(real).toHaveProperty(n);
    expect(new Set(names).size).toBe(names.length);
  });

  test("one GraphQL validator per operation document", () => {
    const docs = readInputs(ROOT).documents;
    expect(docs).toHaveLength(17);
    for (const src of docs) {
      const m = /^\s*(?:query|mutation)\s+(\w+)/m.exec(src.replace(/^#.*$/gm, ""));
      expect(real).toHaveProperty(`${m?.[1] ?? "?"}ResultSchema`);
    }
  });

  test("generated files import only zod", () => {
    for (const f of ["graphql.ts", "rest.ts", "index.ts"]) {
      const text = readFileSync(join(ROOT, "lib/alexa-client/src/generated/validators", f), "utf8");
      const specs = [...text.matchAll(/from\s+"([^"]+)"/g)].map((m) => m[1]);
      expect(specs.filter((s) => s !== "zod" && !s?.startsWith("./"))).toEqual([]);
      expect(text.startsWith("// GENERATED by tools/emit-zod")).toBe(true);
    }
  });

  test("the committed validators are up to date (--check) and a hand edit is drift", async () => {
    expect((await run(ROOT, true)).ok).toBe(true);
    const dir = mkdtempSync(join(tmpdir(), "emit-zod-"));
    cpSync(join(ROOT, "lib/alexa-client/spec"), join(dir, "lib/alexa-client/spec"), {
      recursive: true,
    });
    const fresh = await run(dir, false);
    expect(fresh.ok).toBe(true);
    expect((await run(dir, true)).ok).toBe(true);
    const file = join(dir, "lib/alexa-client/src/generated/validators/rest.ts");
    writeFileSync(file, `${readFileSync(file, "utf8")}// edit\n`);
    const res = await run(dir, true);
    expect(res.ok).toBe(false);
    expect(res.message).toContain("rest.ts");
  });
});
