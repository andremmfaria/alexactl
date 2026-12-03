// Generates a synthetic 200 operation catalog .tsp shaped like the D2 catalog tier.
import { writeFileSync } from "node:fs";

const verbs = ["get", "post", "put", "delete"];
const lines = [
  'import "@typespec/http";',
  'import "@typespec/openapi";',
  "using TypeSpec.Http;",
  "using TypeSpec.OpenAPI;",
  '@service(#{ title: "Synthetic catalog" })',
  'namespace Catalog;',
  "",
];
for (let i = 0; i < 200; i++) {
  const verb = verbs[i % 4];
  const n = String(i).padStart(3, "0");
  const hasBody = verb === "post" || verb === "put";
  const params = [`@query q${i % 7}?: string`];
  if (hasBody) params.unshift("@body body: unknown");
  lines.push(
    `@route("/api/fam${i % 10}/op${n}")`,
    `@${verb}`,
    `@extension("x-provenance", #{ status: "CONFIRMED-static", evidence: "fn-${n}" })`,
    `op Op${n}(${params.join(", ")}): unknown;`,
    ""
  );
}
writeFileSync("synthetic200.tsp", lines.join("\n"));
