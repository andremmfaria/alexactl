import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { load } from "js-yaml";
import { describe, expect, test } from "@jest/globals";
import { extractAppendixB, renderAppendixB } from "../appendixB.ts";
import { extractCallsites, renderCallsites } from "../callsites.ts";
import { loadScope } from "../scope.ts";
import { validateScope } from "../../../lib/alexa-client/src/spec/validate.ts";

// Synthetic rows written for this test: they exercise each D3 item 1 rule, none is a real row.
const doc = (...rows: string[]): string =>
  [
    "# Title",
    "",
    "## Appendix A. Descriptor table (all 10 entries)",
    "",
    "Format: x.",
    "",
    ...rows,
  ].join("\n");

const TEN = [
  "- GET  EmptyOne #1",
  "- GET api/mp/Thing NoSlash #2",
  "- GET /api/devices/{id} Twin #3",
  "- PUT /api/devices/{id} Twin #3",
  "- GET /api/activities?startTime={startTime};endTime={endTime}; GetActs #4",
  "- POST /api/mss/ Mss #5",
  "- POST /api/mss/ MssAgain #5",
  "- DELETE /api/dnd/{x} DelDnd #6",
  "- GET /api/lemur/a Lemur #7",
  "- GET /api/np/x NpX #8",
];

describe("callsites", () => {
  test("ten row fixture snapshot", () => {
    const res = extractCallsites(doc(...TEN), { expectedRows: 10 });
    expect(res.collapsed).toBe(1);
    expect(res.rejected).toEqual([{ row: 1, label: "EmptyOne", fn: "1", reason: "empty-uri" }]);
    expect(
      res.emitted.map((o) => [
        o.operationId,
        o.method,
        o.pathTemplate,
        o.queryParams,
        o.family,
        o.notes,
      ]),
    ).toEqual([
      ["NoSlash", "GET", "/api/mp/Thing", [], "mp", ["leading-slash-added"]],
      ["Twin_get1", "GET", "/api/devices/{id}", [], "devices", ["label-suffixed"]],
      ["Twin_put2", "PUT", "/api/devices/{id}", [], "devices", ["label-suffixed"]],
      [
        "GetActs",
        "GET",
        "/api/activities",
        ["startTime", "endTime"],
        "activities",
        ["semicolon-joiner-rewritten"],
      ],
      ["Mss", "POST", "/api/mss/", [], "mss", []],
      ["DelDnd", "DELETE", "/api/dnd/{x}", [], "dnd", []],
      ["Lemur", "GET", "/api/lemur/a", [], "lemur", []],
      ["NpX", "GET", "/api/np/x", [], "np", []],
    ]);
    expect(res.emitted[4]?.labels).toEqual(["Mss", "MssAgain"]);
    expect(res.emitted[4]?.evidence).toEqual({ source: "R-011-appendix-a", fn: "5", rows: [6, 7] });
    expect(res.rows).toBe(res.emitted.length + res.collapsed + res.rejected.length);
    const out = renderCallsites(res, ["devices", "dnd", "np", "activities"]);
    const committed = JSON.parse(out.committed) as {
      counts: Record<string, unknown>;
      operations: { operationId: string }[];
    };
    expect(committed.operations.map((o) => o.operationId)).toEqual([
      "Twin_get1",
      "Twin_put2",
      "GetActs",
      "DelDnd",
      "NpX",
    ]);
    expect(committed.counts).toMatchObject({
      rows: 10,
      emitted: 8,
      collapsed: 1,
      rejected: 1,
      scoped: 5,
      outOfScope: 3,
    });
  });

  test("unknown shape fails loudly", () => {
    expect(() =>
      extractCallsites(doc(...TEN.slice(0, 9), "- PATCH /api/x Foo #9"), { expectedRows: 10 }),
    ).toThrow(/unknown row shape/);
    expect(() =>
      extractCallsites(doc(...TEN.slice(0, 9), "- GET /api/x Foo"), { expectedRows: 10 }),
    ).toThrow(/unknown row shape/);
    expect(() =>
      extractCallsites(doc(...TEN.slice(0, 9), "- GET /api/x?a Foo #9"), { expectedRows: 10 }),
    ).toThrow(/query parameter/);
  });

  test("wrong count fails loudly", () => {
    expect(() => extractCallsites(doc(...TEN.slice(0, 9)), { expectedRows: 10 })).toThrow(
      /expected 10 rows, found 9/,
    );
  });
});

const B = (...rows: string[]): string =>
  [
    "## Appendix B. GraphQL operation index (3 unique names)",
    "",
    "text",
    "",
    "| kind | operationName | root fields | variables | n |",
    "|---|---|---|---|---|",
    ...rows,
  ].join("\n");

describe("appendix B", () => {
  const rows = [
    "| query | Alpha | a | ($x: Int) | 1 |",
    "| mutation | Beta | b |  | 2 |",
    "| query | Gamma | c |  | 1 |",
  ];
  test("counts, hash and scoping", () => {
    const res = extractAppendixB(B(...rows), { expectedNames: 3 });
    const out = renderAppendixB(res, []);
    const c = JSON.parse(out.committed) as {
      counts: unknown;
      operations: unknown[];
      sortedNamesSha256: string;
    };
    expect(c.counts).toEqual({
      names: 3,
      scoped: 0,
      excluded: 3,
      kinds: { mutation: 1, query: 2 },
    });
    expect(c.operations).toEqual([]);
    expect(c.sortedNamesSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(out.committed).not.toContain("Alpha");
    expect(out.local).toContain("Alpha");
    expect(JSON.parse(renderAppendixB(res, ["Beta"]).committed).operations).toHaveLength(1);
  });
  test("unknown shapes and counts fail loudly", () => {
    expect(() =>
      extractAppendixB(B(...rows, "| weird | D | d |  | 1 |"), { expectedNames: 4 }),
    ).toThrow(/unknown row shape/);
    expect(() =>
      extractAppendixB(B(...rows, "| query | Alpha | a |  | 1 |"), { expectedNames: 4 }),
    ).toThrow(/not unique|heading count/);
    expect(() => extractAppendixB(B(...rows), { expectedNames: 4 })).toThrow(/expected 4 names/);
  });
});

describe("committed research documents", () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
  const read = (f: string): string => readFileSync(join(root, "docs/project/research", f), "utf8");
  test("real counts, deterministic output", () => {
    const md = read("R-011-alexa-app-rest-callsites.md");
    const res = extractCallsites(md);
    expect(res.rows).toBe(615);
    expect(res.emitted.length + res.collapsed + res.rejected.length).toBe(615);
    const fams = loadScope(
      readFileSync(join(root, "lib/alexa-client/spec/scope.yaml"), "utf8"),
    ).restFamilies;
    expect(renderCallsites(extractCallsites(md), fams)).toEqual(renderCallsites(res, fams));
    const b = read("R-010-alexa-app-api-spec.md");
    expect(extractAppendixB(b).names).toHaveLength(357);
    expect(renderAppendixB(extractAppendixB(b), [])).toEqual(
      renderAppendixB(extractAppendixB(b), []),
    );
  });
});

describe("scope.yaml as the family source", () => {
  const scopeText = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), "../../../lib/alexa-client/spec/scope.yaml"),
    "utf8",
  );

  test("the tool loader and the library validator accept the committed file", () => {
    const scope = loadScope(scopeText);
    expect(scope.restFamilies).toHaveLength(14);
    expect(scope.restFamilies[0]).toBe("devices");
    expect(validateScope(load(scopeText)).ok).toBe(true);
  });

  test("the loader rejects a missing or malformed family list", () => {
    expect(() => loadScope("schemaVersion: 1\n")).toThrow(/scope/);
    expect(() =>
      loadScope("restFamilies: [a b]\nrestCatalogCount: 1\nexcludedCounts: {rest: 0}\n"),
    ).toThrow(/scope/);
    expect(() =>
      loadScope("restFamilies: []\nrestCatalogCount: 1\nexcludedCounts: {rest: 0}\n"),
    ).toThrow(/scope/);
  });

  test("committed callsites.json agrees with scope.yaml", () => {
    const scope = loadScope(scopeText);
    const committed = JSON.parse(
      readFileSync(
        join(
          dirname(fileURLToPath(import.meta.url)),
          "../../../lib/alexa-client/spec/extracted/callsites.json",
        ),
        "utf8",
      ),
    ) as { scopedFamilies: string[]; counts: { scoped: number; outOfScope: number } };
    expect(committed.scopedFamilies).toEqual(scope.restFamilies);
    expect(committed.counts.scoped).toBe(scope.restCatalogCount);
    expect(committed.counts.outOfScope).toBe(scope.excludedRest);
  });
});
