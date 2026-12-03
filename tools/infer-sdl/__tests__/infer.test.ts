import { describe, expect, test } from "@jest/globals";
import { buildSchema, parse, validate } from "graphql";
import { inferSdl, type SourceDoc } from "../infer.ts";

// Toy document set with placeholder names only.
const TOY: SourceDoc[] = [
  {
    file: "getThing.graphql",
    source: `# @provenance toy INFERRED
query getThing($id: String!, $mode: ThingMode, $ids: [String!]) {
  thing(id: $id, mode: $mode, params: { page: { size: 5 }, tags: [A, B] }) {
    id
    name {
      value
    }
    kids(ids: $ids) {
      id
    }
    parts {
      kind
      ... on Wheel {
        radius
      }
      ... on Door {
        hinge {
          side
        }
      }
    }
    result {
      __typename
      ... on Failure {
        message
      }
    }
  }
}`,
  },
  {
    file: "setThing.graphql",
    source: `mutation setThing($input: SetThingInput!, $label: String) {
  setThing(input: $input, extra: { label: $label }) {
    thing {
      id
    }
  }
}
query listThings {
  listThings(listThingsInput: {}) {
    id
  }
}`,
  },
];

describe("inferSdl", () => {
  const r = inferSdl(TOY);

  test("header says RECONSTRUCTED and declares Unverified", () => {
    expect(r.sdl.startsWith("# RECONSTRUCTED, not verified.")).toBe(true);
    expect(r.sdl).toContain("scalar Unverified");
  });

  test("every document validates against the produced schema", () => {
    const schema = buildSchema(r.sdl);
    for (const d of TOY) expect(validate(schema, parse(d.source))).toEqual([]);
    expect(r.operations).toBe(3);
  });

  test("leaves are Unverified and every field is nullable", () => {
    expect(r.sdl).toMatch(/type ThingName \{\n {2}value: Unverified\n\}/);
    expect(r.sdl).not.toContain("!");
  });

  test("variable types become scalars, literal objects become inputs", () => {
    expect(r.sdl).toContain("scalar ThingMode");
    expect(r.sdl).toContain("scalar SetThingInput");
    expect(r.sdl).toContain("scalar ListThingsInput");
    expect(r.sdl).toMatch(
      /input ThingParamsInput \{\n {2}page: ThingParamsPageInput\n {2}tags: \[Unverified\]\n\}/,
    );
    expect(r.sdl).toMatch(/input SetThingExtraInput \{\n {2}label: String\n\}/);
    expect(r.sdl).toContain("thing(id: String, mode: ThingMode, params: ThingParamsInput): Thing");
  });

  test("fragments give an interface with implementations, or a union", () => {
    expect(r.sdl).toContain("interface ThingParts {\n  kind: Unverified\n}");
    expect(r.sdl).toContain(
      "type Wheel implements ThingParts {\n  kind: Unverified\n  radius: Unverified\n}",
    );
    expect(r.sdl).toContain("union ThingResult = Failure");
  });

  test("every type is flagged in inferred-types.json", () => {
    const parsed = JSON.parse(r.json) as {
      status: string;
      counts: { types: number; fields: number };
      types: { name: string; kind: string }[];
    };
    expect(parsed.status).toBe("RECONSTRUCTED");
    const names = parsed.types.map((t) => t.name);
    for (const n of ["Query", "Mutation", "Unverified", "Wheel", "ThingResult", "ThingMode"]) {
      expect(names).toContain(n);
    }
    expect(parsed.counts.types).toBe(names.length);
    expect(parsed.counts.fields).toBe(r.fieldCount);
  });

  test("output is deterministic and independent of document order", () => {
    const again = inferSdl([...TOY].reverse());
    expect(again.sdl).toBe(r.sdl);
    expect(again.json).toBe(r.json);
  });
});

describe("inferSdl failures", () => {
  test("a document that cannot validate fails loudly", () => {
    const docs: SourceDoc[] = [
      { file: "a.graphql", source: "query a { x { y } }" },
      { file: "b.graphql", source: "query b { x }" },
    ];
    expect(() => inferSdl(docs)).toThrow(/does not validate/);
  });

  test("duplicate operation names, parse errors and missing Query fail", () => {
    const q: SourceDoc = { file: "a.graphql", source: "query a { x }" };
    expect(() => inferSdl([q, { ...q, file: "b.graphql" }])).toThrow(/duplicate operation/);
    expect(() => inferSdl([{ file: "c.graphql", source: "query {" }])).toThrow(/c.graphql/);
    expect(() => inferSdl([{ file: "m.graphql", source: "mutation m { x }" }])).toThrow(/Query/);
  });

  test("conflicting argument types are refused", () => {
    const docs: SourceDoc[] = [
      { file: "a.graphql", source: "query a($v: String) { x(p: $v) }" },
      { file: "b.graphql", source: "query b($v: Int) { x(p: $v) }" },
    ];
    expect(() => inferSdl(docs)).toThrow(/conflicting types/);
  });
});
