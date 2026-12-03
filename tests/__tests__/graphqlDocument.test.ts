import { describe, expect, test } from "@jest/globals";
import { classifyDocument, operationName, parseOperations } from "../support/graphqlDocument.mjs";

describe("classifyDocument", () => {
  test.each([
    ["named query", "query CustomerSmartHome { endpoints { items { id } } }", "read"],
    ["anonymous shorthand", "{ endpoints { items { id } } }", "read"],
    ["query with variables and directive", "query Q($a: Int = 1) @live { x(a: $a) }", "read"],
    ["mutation", "mutation Rename($id: ID!) { rename(id: $id) { ok } }", "write"],
    ["anonymous mutation", "mutation { rename { ok } }", "write"],
    ["subscription", "subscription S { changed { id } }", "write"],
    ["leading whitespace and newlines", "\n\n  \tmutation M { a }", "write"],
    ["comment naming mutation above a query", "# mutation\nquery Q { a }", "read"],
    ["comment hiding a mutation keyword", "# query\nmutation M { a }", "write"],
    ["field named mutation", "query Q { mutation { id } }", "read"],
    ["field named mutationCount", "query Q { mutationCount }", "read"],
    ["operation named mutation", "query mutation { a }", "read"],
    ["string argument containing mutation", 'query Q { a(s: "mutation { x }") }', "read"],
    ["string with escaped quote", 'query Q { a(s: "x\\" mutation { y }") }', "read"],
    ["block string containing mutation", 'query Q { a(s: """\nmutation {\n""") }', "read"],
    ["fragment before a query", "fragment F on T { id }\nquery Q { ...F }", "read"],
    ["fragment before a mutation", "fragment F on T { id }\nmutation M { ...F }", "write"],
    ["query plus mutation in one document", "query Q { a }\nmutation M { b }", "write"],
    ["empty text", "", "unknown"],
    ["not a string", undefined, "unknown"],
    ["only comments", "# query Q { a }", "unknown"],
    ["unbalanced braces", "query Q { a ", "unknown"],
    ["unrelated text", "hello world", "unknown"],
  ] as const)("%s", (_label, doc, expected) => {
    expect(classifyDocument(doc)).toBe(expected);
  });
});

describe("operationName", () => {
  test("reads the name, ignoring comments and fragments", () => {
    expect(
      operationName("# mutation Evil\nfragment F on T { id }\nquery CustomerSmartHome { a }"),
    ).toBe("CustomerSmartHome");
  });
  test("is null for anonymous operations", () => {
    expect(operationName("{ a }")).toBeNull();
    expect(operationName("query { a }")).toBeNull();
    expect(operationName("query ($a: Int) { a }")).toBeNull();
  });
  test("parseOperations lists every operation", () => {
    expect(parseOperations("query A { a } mutation B { b }")).toEqual([
      { type: "query", name: "A" },
      { type: "mutation", name: "B" },
    ]);
  });
});
