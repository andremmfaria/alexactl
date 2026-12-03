# T0.5 verdict: TypeSpec go or no-go (decision D2)

Verdict: GO. TypeSpec stays the REST source of truth and T2.4 is unchanged. Every item of the D2 written criterion held on a real compile.

Environment: devel via dv, Node v22.22.1, npm 9.2.0, 56 cores. Scratch dir `<spike-scratch>/T0.5/`, nothing touched in the repo. Pins: `@typespec/compiler@1.18.0`, `@typespec/openapi3@1.18.0`, emitting OpenAPI 3.1.0. All operations are placeholders (widgets, rules, things).

## Criterion 1: modeled tier shorter and clearer than YAML for three operations

Three operations: `GET /api/widgets` (query params, paged response, error envelope), `DELETE /api/widgets/{id}` (204 or error), `POST /api/rules` (body model, response model, error envelope). Files: `main.tsp` and `handwritten.yaml`.

| Measure | TypeSpec (`main.tsp` lines 1 to 53, three ops plus 4 models and 2 templates) | Hand written OpenAPI YAML (`handwritten.yaml`) |
|---|---|---|
| Lines | 53 | 102 |
| Bytes | 1.27 KB | 2.85 KB |
| Emitted YAML for the same content | 255 lines (includes the 4 awkward-case operations) | n/a |

The `.tsp` is about half the size. The error envelope is one model plus an intersection with a status code, where the YAML needs a `components/responses` entry and a `$ref` per status. `Paged<T>` is a real template, though in this spike it is used once, so the template benefit is only shown by shape and would pay off when the modeled tier reuses it. Models carry comments next to them. `Rule` extends `RuleInput` with a spread instead of `allOf`.

Parsed comparison (`validate.mjs`): all three operations have the same operationId and an identical `x-provenance` object in the emitted and the hand written document.

Steelman against: at 3 operations the saving is about 50 lines, and the template advantage is untested at 25. A hand written YAML with `$ref` responses is not unreadable. The case for TypeSpec rests on the modeled tier reusing envelope and paging models, as D2 argues, and on the catalog tier being generated (see the 200 operation result).

## Criterion 2: x-provenance survives emission

Yes. `@extension("x-provenance", #{ status: "VERIFIED-live", evidence: "fixture-001" })` lands as a vendor extension on the operation with nested objects and arrays intact (a `labels` array and a `note` string also survived). 200 of 200 synthetic operations carry it.

Limit found: a template alias that builds the provenance object (`alias Prov<S, E> = #{ status: S, evidence: E }`) fails with `expect-value: Status refers to a type, but is being used as a value`. Object literals are values and cannot take type parameters. The extractor therefore writes the literal inline per operation, which it does anyway. Not a blocker. A `const` per operation was not tried.

## Criterion 3: the three awkward catalog cases of D3 item 1

All three compile and emit correctly.

- Query string with the `;` joiner: `GET /api/things?alpha=..;beta=..` becomes two declared `@query` parameters (`alpha`, `beta`) under route `/api/things`. The rewrite note rides in `x-provenance.note`. A literal `?` in a route was not attempted, D3 already rules it out.
- Repeated label on two paths: two operations with `@operationId("DeregisterThing_delete_1")` and `..._2`, one on `/api/things/{id}/deregister` (path param), one on `/api/things/deregister` (query param). The `@operationId` decorator overrides the default name, so the extractor controls the suffix. The TypeSpec operation names (`DeregisterThing1`, `DeregisterThing2`) are internal and must still be unique inside the namespace, which the extractor must also guarantee.
- Repeated verb and path: collapsed to one operation, with both labels in `x-provenance.labels` (`SyncThings`, `RefreshThings`). Emitting two operations on the same verb and path was not tried; the D3 rule collapses them, and OpenAPI cannot hold two anyway.

Quirks seen in the emitted YAML: query parameters carry `explode: false`, `unknown` becomes `schema: {}`, and the default response description is boilerplate ("The request has succeeded."). Generators that read the YAML must tolerate these. T2.4 should snapshot the committed `openapi.yaml` so a compiler bump shows these as diffs.

## Criterion 4: synthetic 200 operation compile

`gen200.mjs` writes `synthetic200.tsp`: 200 operations over 10 route families, 4 verbs, a query parameter each, a body of `unknown` on post and put, and `x-provenance` on every one. Result: compiles with no diagnostics, emits 200 operationIds, 200 `x-provenance`, about 99 KB of YAML. Two compiles of `main.tsp` produced byte identical output, so the T2.4 determinism acceptance is plausible.

## Build time

Wall clock of `tsp compile` including Node start, on devel (3 runs each):

| Input | Time |
|---|---|
| `main.tsp` (7 operations) | 2.32 to 2.41 s |
| `synthetic200.tsp` (200 operations) | 2.60 to 2.88 s |

The first compile of each was 2.4 s and 2.6 s. Fixed start up cost dominates (about 2.3 s); 200 operations add about 0.3 to 0.5 s. The emitter step itself reported 64 ms for 7 operations and 219 ms for 200. This is fine for a `gen` script and a `gen:check` gate.

## Dependency weight

From `npm install --save-exact @typespec/compiler@1.18.0 @typespec/openapi3@1.18.0` on npm 9 (peers are auto installed):

| Measure | Value |
|---|---|
| Install time, warm npm cache | 4.1 s |
| Install time, cold cache | 8.8 s |
| `node_modules` apparent size | 45.9 MB (`du -sh` reported 13 MB, a filesystem compression artefact; use the apparent figure) |
| Files | 8096 |
| Unique name@version packages | 81 (60 top level directories) |
| `@typespec/compiler` | 4.5 MB |
| `@typespec/openapi3` | 0.9 MB |
| `@typespec/http` | 0.6 MB |
| `@typespec/asset-emitter` | 0.17 MB |
| `@typespec/openapi` | 0.1 MB |

Peer set of `@typespec/openapi3@1.18.0`: `http` and `openapi` (required, both installed at 1.18.0 and compiler 1.18.0), and `events`, `sse`, `streams`, `versioning`, `json-schema`, `xml` (all marked optional in `peerDependenciesMeta`). npm did not install the optional ones, and the compile worked without them. Pinning set: compiler, openapi3, http, openapi at exactly 1.18.0 (the lockfile pins http and openapi transitively). The optional peers (`events`, `sse`, `streams`, `versioning` at ^0.88.0, `json-schema` at ^1.18.0) need no pin unless a spec starts using them.

Direct runtime deps of `openapi3` include `@scalar/openapi-parser`, `@scalar/json-magic`, `@scalar/types`, `@scalar/openapi-types`, `yaml` and `@typespec/asset-emitter`, which is where much of the 81 packages comes from.

`npm audit` reports 6 high findings, all rooted in `tar <=8.0.1` pulled by `@typespec/compiler` (tar 7.5.24). It is a build time only tool and never runs on untrusted input here. Record it as a known accepted advisory in the T1.1 or T0.6 pin notes and recheck on each TypeSpec bump. The root `npm audit` gate (if the plan has one) may need an allow entry for a dev dependency path.

## Consequences for the plan

- D2 stays as written. T2.4 stays as written. No switch to direct OpenAPI.
- T2.4 notes: use `@operationId` for ordinal suffixed labels, write the provenance literal inline per operation, set `emitter-output-dir` so the output path is `spec/openapi/openapi.yaml` (the emitter nests under `@typespec/openapi3/` by default), and snapshot the emitted YAML to catch `explode: false` and description changes on upgrade.
- Exit path unchanged: the committed `openapi.yaml` is a complete fallback if TypeSpec later hurts.
- T12.9 can record this as the answer to Q5 (TypeSpec kept).

## Files

All under `<spike-scratch>/T0.5/`: `main.tsp`, `handwritten.yaml`, `tspconfig.yaml`, `gen200.mjs`, `synthetic200.tsp`, `compile.sh`, `check200.sh`, `validate.mjs`, `install.sh`, `measure.sh`, `measure2.sh`, `package.json`, `package-lock.json`, `tsp-output/`.
