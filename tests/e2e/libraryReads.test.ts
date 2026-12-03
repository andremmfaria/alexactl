import { expect, test } from "@jest/globals";
import { withSandbox } from "../support/sandbox.js";

// Sandbox level proof for the library read path: the mock serves a library document from
// tests/support/fixtures/library by operation name and logs it as a read, and the read only check
// accepts it while refusing a mutation document. No CLI command is involved (that is T7.1).
const post = (query: string) =>
  `import https from "node:https";
const req = https.request({ method: "POST", hostname: "alexa.amazon.co.uk", path: "/nexus/v1/graphql" }, (res) => {
  let b = ""; res.on("data", (c) => (b += c)); res.on("end", () => process.stdout.write(b));
});
req.end(JSON.stringify({ query: ${JSON.stringify(query)}, variables: {} }));`;

test("a library read document is served from a fixture and recognized as a read", async () => {
  await withSandbox({ seed: false }, async (sandbox) => {
    const run = await sandbox.runNode(
      post("# mutation in a comment\nquery CustomerSmartHome { endpoints { items { id } } }"),
    );
    expect(run.code).toBe(0);
    const graphql = run.requests.filter((r) => r.path === "/nexus/v1/graphql");
    expect(graphql.map((r) => r.kind)).toEqual(["read"]);
    const body = JSON.parse(run.stdout) as {
      _note?: unknown;
      data: { endpoints: { items: unknown[] } };
    };
    expect(body._note).toBeUndefined();
    expect(body.data.endpoints.items).toHaveLength(1);
    sandbox.expectClean(run);
    sandbox.expectReadOnly(run);
  });
});

test("a mutation document is a write and fails the read only check", async () => {
  await withSandbox({ seed: false }, async (sandbox) => {
    const run = await sandbox.runNode(post("mutation CustomerSmartHome { rename { ok } }"));
    expect(run.requests.filter((r) => r.path === "/nexus/v1/graphql").map((r) => r.kind)).toEqual([
      "write",
    ]);
    expect(() => sandbox.expectReadOnly(run)).toThrow();
  });
});

test("a read document with no library fixture falls through to the existing routes", async () => {
  await withSandbox({ seed: false }, async (sandbox) => {
    const run = await sandbox.runNode(post("query NoSuchOperation { a }"));
    expect(run.requests.filter((r) => r.path === "/nexus/v1/graphql").map((r) => r.kind)).toEqual([
      "unmocked",
    ]);
  });
});
