import { mkdtempSync, readFileSync, rmSync, cpSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "@jest/globals";
import { load } from "js-yaml";
import { parseAppendixA } from "../../extract/callsites.ts";
import { build, readDeprecated, run } from "../generate.ts";
import { readOperations, type OpenApiDoc } from "../table.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const SPEC = join(ROOT, "lib/alexa-client/spec");
const doc = load(readFileSync(join(SPEC, "openapi/openapi.yaml"), "utf8")) as OpenApiDoc;
const deprecated = readDeprecated(readFileSync(join(SPEC, "scope.yaml"), "utf8"));
const rows = readOperations(doc, deprecated);

// The comparable shape of a call-site uri: placeholder names and query values dropped, `;`
// treated as `&`, leading slash added, an empty trailing segment dropped.
function shape(uri: string): string {
  const [p = "", q = ""] = uri.split("?");
  const path = (p.startsWith("/") ? p : `/${p}`).replace(/\{[^}]*\}/g, "{}");
  const query = q
    .split(/[;&]/)
    .filter((s) => s !== "")
    .map((s) => `${s.split("=")[0] ?? ""}=_`);
  return query.length > 0 ? `${path}?${query.join("&")}` : path;
}

describe("path template round trip", () => {
  const raw = parseAppendixA(
    readFileSync(join(ROOT, "docs/project/research/R-011-alexa-app-rest-callsites.md"), "utf8"),
  );
  const catalog = rows.filter((r) => r.provenance["tier"] === "catalog");

  test("every catalog row rebuilds its call-site uri from path plus query, joined with &", () => {
    expect(catalog.length).toBeGreaterThan(40);
    for (const r of catalog) {
      const first = (r.provenance["rows"] as number[])[0] ?? 0;
      const src = raw.find((x) => x.index === first);
      expect(src?.verb).toBe(r.method);
      const template =
        r.query.length === 0 ? r.path : `${r.path}?${r.query.map((q) => `${q}={${q}}`).join("&")}`;
      expect(template).not.toContain(";");
      expect(shape(template)).toBe(shape(src?.uri ?? ""));
    }
  });

  test("the semicolon joined rows exist and come out with &", () => {
    const semi = catalog.filter((r) =>
      (r.provenance["notes"] as string[] | undefined)?.includes("semicolon-joiner-rewritten"),
    );
    expect(semi.length).toBe(5);
    for (const r of semi) {
      const src = raw.find((x) => x.index === (r.provenance["rows"] as number[])[0]);
      expect(src?.uri).toContain(";");
      expect(r.query.length).toBeGreaterThan(1);
    }
  });

  test("renamed path placeholders keep the table in step with the template", () => {
    const renamed = catalog.filter((r) =>
      (r.provenance["notes"] as string[] | undefined)?.includes("path-param-renamed"),
    );
    for (const r of renamed) {
      expect(r.pathParams).toEqual([...r.path.matchAll(/\{([^}]+)\}/g)].map((m) => m[1]));
    }
  });
});

describe("generator", () => {
  test("rejects an unknown deprecated id and a duplicate", () => {
    expect(() => readOperations(doc, ["NoSuchOperation"])).toThrow("not in the spec");
    expect(() => readDeprecated("deprecatedOperations: [A, A]")).toThrow("duplicate");
    expect(() => readDeprecated("deprecatedOperations: 3")).toThrow("list of strings");
  });

  test("is deterministic and the committed output is current", async () => {
    const a = await build(ROOT);
    expect(await build(ROOT)).toEqual(a);
    expect(a["operations.ts"]).toContain("export const restOperations");
    const res = await run(ROOT, true);
    expect(res).toEqual({ ok: true, message: "spec:codegen-rest --check: up to date" });
  });

  test("--check fails after a hand edit of a generated file", async () => {
    const tmp = mkdtempSync(join(tmpdir(), "codegen-rest-test-"));
    try {
      cpSync(join(ROOT, "lib/alexa-client/spec"), join(tmp, "lib/alexa-client/spec"), {
        recursive: true,
      });
      const out = join(tmp, "lib/alexa-client/src/generated/rest");
      mkdirSync(out, { recursive: true });
      for (const f of ["types.ts", "operations.ts"]) {
        cpSync(join(ROOT, "lib/alexa-client/src/generated/rest", f), join(out, f));
      }
      writeFileSync(join(tmp, "package.json"), readFileSync(join(ROOT, "package.json")));
      expect((await run(tmp, true)).ok).toBe(true);
      writeFileSync(
        join(out, "operations.ts"),
        `${readFileSync(join(out, "operations.ts"), "utf8")}// edit\n`,
      );
      const res = await run(tmp, true);
      expect(res.ok).toBe(false);
      expect(res.message.replaceAll("\\", "/")).toContain(
        "stale: lib/alexa-client/src/generated/rest/operations.ts",
      );
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });
});
