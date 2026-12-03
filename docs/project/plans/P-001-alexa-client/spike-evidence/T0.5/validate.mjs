import { readFileSync } from "node:fs";
import { parse } from "yaml";

const emitted = parse(readFileSync("tsp-output/main/@typespec/openapi3/openapi.yaml", "utf8"));
const hand = parse(readFileSync("handwritten.yaml", "utf8"));
const ops = (doc) => {
  const out = {};
  for (const [p, item] of Object.entries(doc.paths))
    for (const [m, op] of Object.entries(item)) out[`${m.toUpperCase()} ${p}`] = op;
  return out;
};
const e = ops(emitted);
const h = ops(hand);
for (const k of Object.keys(h)) {
  const same = JSON.stringify(h[k]["x-provenance"]) === JSON.stringify(e[k]?.["x-provenance"]);
  const ids = h[k].operationId === e[k]?.operationId;
  console.log(k, "provenance-equal:", same, "operationId-equal:", ids);
}
console.log("emitted ops:", Object.keys(e).length);
const syn = parse(readFileSync("tsp-output/synthetic/@typespec/openapi3/openapi.yaml", "utf8"));
const s = ops(syn);
console.log("synthetic ops:", Object.keys(s).length, "all have provenance:", Object.values(s).every((o) => o["x-provenance"]?.status === "CONFIRMED-static"));
