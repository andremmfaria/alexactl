#!/usr/bin/env bash
cd "$(dirname "$0")"
node gen200.mjs
bash compile.sh synthetic200.tsp tsp-output/synthetic
f=tsp-output/synthetic/@typespec/openapi3/openapi.yaml
echo "operationIds: $(grep -c 'operationId:' $f)"
echo "x-provenance: $(grep -c 'x-provenance:' $f)"
echo "yaml bytes: $(wc -c < $f)"
echo "== 3 cold runs"
for i in 1 2 3; do bash compile.sh synthetic200.tsp tsp-output/synthetic | tail -1; done
echo "== 3 runs main.tsp"
for i in 1 2 3; do bash compile.sh main.tsp tsp-output/main | tail -1; done
echo "== determinism"
bash compile.sh main.tsp tsp-output/m1 >/dev/null; bash compile.sh main.tsp tsp-output/m2 >/dev/null
cmp tsp-output/m1/@typespec/openapi3/openapi.yaml tsp-output/m2/@typespec/openapi3/openapi.yaml && echo identical
echo "== validate handwritten + emitted parse as YAML and compare ops/provenance"
node validate.mjs
echo "== who pulls tar"
npm ls tar 2>&1 | head -12
