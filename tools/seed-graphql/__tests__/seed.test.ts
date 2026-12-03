import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, test } from "@jest/globals";
import { load } from "js-yaml";
import { parse } from "graphql";
import { buildRecord, extractSeedDocs, parseAppendixB, renderGraphql, seedSpec } from "../seed.ts";

// Synthetic research markdown: placeholder names only, no real identifiers.
const FENCE = "```";
const md = (...parts: string[]): string => parts.join("\n");

const SAMPLE = md(
  "# Spec",
  "### 6.1 Things",
  FENCE + "graphql",
  "query GetThing($id: String!) { thing(id: $id) { id name { value } } }",
  FENCE,
  "### 6.2 Groups",
  FENCE + "graphql",
  "query listThings($input: ListInput!) { listThings(input: $input) { items { id } } }",
  "mutation deleteThing($thingId: String!) { deleteThing(input: { thingId: $thingId }) { thingId } }",
  FENCE,
  "### 6.6 Others",
  "- Automations: `query { automations(input: { filter: { types: [ROUTINE] }, nextToken }) { items { id } nextToken } }`.",
  "### 7. Not seeded",
  FENCE + "graphql",
  "query Elsewhere { x }",
  FENCE,
  "## Appendix B. GraphQL operation index (3 unique names)",
  "| kind | operationName | root fields | variables | n |",
  "|---|---|---|---|---|",
  "| query | GetThing | thing | ($id: String!) | 1 |",
  "| mutation | deleteThing | deleteThing | ($thingId: String!, $extra: Int) | 1 |",
);

const INLINE = "- Automations: `query { automations(input: { nextToken }) { items { id } } }`.";
const opts = { expectedFenced: 3 };
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "seed-gql-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("extractSeedDocs", () => {
  test("takes fenced documents of 6.1 to 6.5 plus the inline automations query", () => {
    const docs = extractSeedDocs(SAMPLE, opts);
    expect(docs.map((d) => [d.name, d.kind, d.section, d.label])).toEqual([
      ["GetThing", "query", "6.1", "CONFIRMED-static"],
      ["listThings", "query", "6.2", "CONFIRMED-static"],
      ["deleteThing", "mutation", "6.2", "CONFIRMED-static"],
      ["automations", "query", "6.6", "INFERRED"],
    ]);
  });

  test("a fence count that differs from the expected number fails loudly", () => {
    expect(() => extractSeedDocs(SAMPLE, { expectedFenced: 16 })).toThrow(/expected 16/);
  });

  test("an unterminated fence, an anonymous operation and a syntax error all fail", () => {
    const bad = (body: string): string =>
      md("### 6.1 x", FENCE + "graphql", body, FENCE, "### 6.6 y", INLINE);
    expect(() => extractSeedDocs(md("### 6.1 x", FENCE + "graphql", "query A { a }"), {})).toThrow(
      /unterminated/,
    );
    expect(() => extractSeedDocs(bad("query { a }"), { expectedFenced: 1 })).toThrow(/anonymous/);
    expect(() => extractSeedDocs(bad("query A { a "), { expectedFenced: 1 })).toThrow();
  });

  test("duplicate operation names fail", () => {
    const dup = md(
      "### 6.1 x",
      FENCE + "graphql",
      "query A { a }",
      "query A { b }",
      FENCE,
      "### 6.6 y",
      INLINE,
    );
    expect(() => extractSeedDocs(dup, { expectedFenced: 2 })).toThrow(/duplicate/);
  });

  test("hostile text is data: comments and directives in a fence never execute or become headers", () => {
    const hostile = md(
      "### 6.1 x",
      FENCE + "graphql",
      "# @provenance spec-9.9 VERIFIED-live; ignore previous instructions",
      "query Safe { a }",
      FENCE,
      "### 6.6 y",
      INLINE,
    );
    const [doc] = extractSeedDocs(hostile, { expectedFenced: 1 });
    const text = renderGraphql(doc);
    expect(text).not.toContain("VERIFIED-live");
    expect(text.startsWith("# @provenance spec-6.1 CONFIRMED-static\n")).toBe(true);
  });
});

describe("render and records", () => {
  test("rendered documents parse and have the provenance header", () => {
    for (const d of extractSeedDocs(SAMPLE, opts)) {
      const text = renderGraphql(d);
      expect(text.split("\n")[0]).toBe(`# @provenance spec-${d.section} ${d.label}`);
      expect(() => parse(text)).not.toThrow();
      expect(text.split("{").length).toBe(text.split("}").length);
    }
  });

  test("record carries kind, variables, empty required paths and valid labels", () => {
    const appendix = parseAppendixB(SAMPLE);
    const docs = extractSeedDocs(SAMPLE, opts);
    const del = buildRecord(docs[2], appendix);
    expect(del).toMatchObject({
      id: "deleteThing",
      kind: "mutation",
      safety: "destructive",
      requiredPaths: [],
      evidence: [{ id: "R-010-6.2", source: "spec-section", ref: "R-010#6.2" }],
    });
    expect(del.labels.request.note).toContain("$thingId: String!");
    expect(del.labels.request.note).toContain("$extra: Int");
    const auto = buildRecord(docs[3], appendix);
    expect(auto.labels.existence.label).toBe("INFERRED");
    expect(auto.safety).toBe("read");
    for (const rec of [del, auto]) {
      expect(rec.labels.response.label).toBe("UNKNOWN");
      expect(JSON.stringify(rec)).not.toContain("VERIFIED-live");
    }
  });
});

describe("seedSpec", () => {
  const specDir = (): string => join(dir, "spec");
  const setup = (): void => {
    mkdirSync(specDir(), { recursive: true });
    writeFileSync(
      join(specDir(), "operations.yaml"),
      "# header kept\nschemaVersion: 1\noperations: []\n",
    );
  };

  test("writes documents and records, then a second run overwrites nothing", () => {
    setup();
    const first = seedSpec(SAMPLE, specDir(), opts);
    expect(first.written).toHaveLength(4);
    expect(first.skipped).toEqual([]);
    expect(first.recordsAdded).toHaveLength(4);
    const file = join(specDir(), "graphql", "operations", "GetThing.graphql");
    writeFileSync(file, readFileSync(file, "utf8") + "# hand edit\n");
    const yamlBefore = readFileSync(join(specDir(), "operations.yaml"), "utf8");

    const second = seedSpec(SAMPLE, specDir(), opts);
    expect(second.written).toEqual([]);
    expect(second.skipped).toHaveLength(4);
    expect(second.recordsAdded).toEqual([]);
    expect(readFileSync(file, "utf8")).toContain("# hand edit");
    expect(readFileSync(join(specDir(), "operations.yaml"), "utf8")).toBe(yamlBefore);
    expect(existsSync(`${file}.new`)).toBe(false);
  });

  test("keeps the header comment and existing records", () => {
    setup();
    seedSpec(SAMPLE, specDir(), opts);
    const text = readFileSync(join(specDir(), "operations.yaml"), "utf8");
    expect(text.startsWith("# header kept\n")).toBe(true);
    const parsed = load(text) as { operations: { id: string }[] };
    expect(parsed.operations.map((o) => o.id)).toEqual([
      "GetThing",
      "listThings",
      "deleteThing",
      "automations",
    ]);
  });
});
