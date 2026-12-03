# T0.6 verdict: toolchain compatibility

Run on devel on 2026-12-02 in `<spike-scratch>/T0.6/`, each project seeded with the root `devDependencies` (typescript `~6.0.3` resolved to 6.0.3, zod `^4.6.7`). No repo file was edited.

## Pinned version set

| Package | Pin | Note |
| --- | --- | --- |
| `@graphql-codegen/cli` | 8.0.0 | peer `graphql ^16 or ^17`, engines node >=22.18 |
| `@graphql-codegen/client-preset` | 7.0.1 | pulls typescript, typescript-operations 7.0.3, gql-tag-operations, typed-document-node |
| `graphql` | 17.1.0 (preferred), 16.15.0 (works equally) | both pass every cell; 17.1 engines `^22 or ^24 or >=26`; 16.15 is `latest-16` |
| `typescript` | 6.0.3 (root `~6.0.3`) | TypeScript 7 (`latest` on the registry) was not evaluated, as R1-16 asks |
| `openapi-typescript` | 7.13.0 only with an npm `overrides` entry (see below) | declared peer `typescript ^5.x` |
| `@hey-api/openapi-ts` | 0.99.0 exact | peer accepts TypeScript 6, engines node >=22.18, pre 1.0 so exact pin |
| `zod` | 4.6.7 (root) | `z.looseObject`, `z.int` used by the generated code |

Runtime used: Node 22.23.4 (npm 10.9.9, nvm) and Node 24.22.2 (npm 11.19.1, mise) on devel. Node 22.16 (mise) is also present but is below the engines floor 22.18 and was not used.

## Codegen config that passed

`documentMode: "string"`, `presetConfig.fragmentMasking: false`, `scalars: { Unverified: "unknown" }`, plus two settings the plan did not list: `config.importExtension: ".js"` and `config.useTypeImports: true`.

Without `importExtension` the generated `gql.ts` and `index.ts` import `./graphql` and `./gql` with no extension, and `tsc` under the root `@tsconfig/node26` (nodenext) fails with TS2835. Without `useTypeImports` the only external import in `graphql.ts` (`DocumentTypeDecoration` from `@graphql-typed-document-node/core`) is a value style import of a type.

Sample: SDL with the `Unverified` and `JSON` scalars, an enum, an input, an interface with two implementations, a named fragment, inline fragments and two operations. Output files `gql.ts`, `graphql.ts`, `index.ts`. `TypedDocumentString` documents carry the exact text. No file in `out/` imports `graphql`. The `Unverified` leaves come out as `unknown`.

## Per combination result

| Combination | npm ci | codegen | graphql import in output | tsc strict nodenext on output plus a consumer file |
| --- | --- | --- | --- | --- |
| graphql 16.15.0, Node 22.23.4 | pass | pass | none | pass |
| graphql 17.1.0, Node 22.23.4 | pass | pass | none | pass |
| graphql 16.15.0, Node 24.22.2 | pass | pass | none | pass |
| graphql 17.1.0, Node 24.22.2 | pass | pass | none | pass |

The four outputs are byte identical (same hash over the three files), so the graphql major and the Node major do not change the generated text. The lockfile was created once on Node 22 (npm 10) and `npm ci` was then run on both Nodes from it.

| REST tooling cell | Result |
| --- | --- |
| `openapi-typescript` 7.13.0 plain, `npm install` on Node 22 | fail, ERESOLVE (`typescript@6.0.3` vs peer `^5.x`), no lockfile is produced so `npm ci` cannot run at all |
| `openapi-typescript` 7.13.0 with `overrides: { "openapi-typescript": { "typescript": "$typescript" } }`, Node 22 and 24 | npm ci pass, generation pass, output identical on both Nodes, output compiles under TS 6 strict nodenext, `npm ls` exits 0 |
| `@hey-api/openapi-ts` 0.99.0, Node 22 and 24 | npm ci pass without any override, generation pass, `@hey-api/typescript` and `zod` plugins output identical on both Nodes |

The override is the scoped form (only under `openapi-typescript`, tied to the root `typescript` with `$typescript`), not `--legacy-peer-deps`. It is a statement that a peer range is wrong, and was proven only on a small sample.

## Emitter verdict

Own emitter (`tools/emit-zod`), as D9 planned. The hey-api zod plugin can be made tolerant but is not the better fit.

What worked with hey-api 0.99.0: no built in loose mode exists, but the `~resolvers` option (object and enum resolvers) produced `z.looseObject`, nullish leaves, `z.string()` for enums, and a required path exception. A runtime check of the generated validators passed: extra fields kept, unknown enum value accepted, null accepted, a missing required `id` and a wrong leaf type rejected.

Why still the own emitter:
- hey-api reads OpenAPI only. The GraphQL side (selection sets over the SDL, the `Unverified` scalar) has no hey-api path, so a second mechanism for GraphQL is needed anyway and D9's single tolerance policy in one place would be lost.
- The resolver key is `~resolvers` (underscore style, unstable by name), the contexts are effectively untyped (`any` in the spike), and the plugin is pre 1.0.
- The resolver also loosened the request layer schemas (path and query objects became nullish loose objects); the policy needs to discriminate on `ctx.path`, which is workable but extra code.
- Unions of all nullish loose members match the first member for any object, so the policy's "union as one loose object with optional fields" needs a custom union resolver too.
- Required paths from `operations.yaml` have to be keyed on `ctx.path` (a `$ref` style path, for example `components/schemas/Device/items/1`), which is awkward for inline schemas.

If the own emitter cost turns out higher than expected, hey-api zod with resolvers is a viable fallback for the REST half only. The spike config is `oas/openapi-ts.tolerant.config.ts` in the scratch dir.

REST types verdict: use `openapi-typescript` 7.13.0 with the scoped override (keeps the plan's `paths` and `operations` interface shape, which suits the operation table of T3.2), or `@hey-api/openapi-ts` 0.99.0 `@hey-api/typescript` plugin if the override is unwanted. Both passed; the second has a declared TS 6 peer. Recommendation: openapi-typescript with the override, because T3.2 asks for it and the override has no runtime cost; revisit only if a real spec breaks it. `@hey-api/openapi-ts` needs `output.importFileExtension` (or `module.extension`) set to `.js` for nodenext, else TS2307 on `./types.gen`.

## Open doubts

- The OpenAPI used is a hand written 3.0 sample, not TypeSpec output. `@typespec/*` was not installed here (T0.5 owns that), so the "TypeSpec emitted sample" part of the plan is only approximated. Re-run `run-oas.sh` against the T0.5 output.
- The GraphQL sample is small (two operations). A real reconstructed SDL with several hundred operations, interfaces and unions was not exercised; codegen time and `gql.ts` size at that scale are unknown.
- npm 11.19 (Node 24) prints a warning that `@parcel/watcher` (install script) and `@swc/core` (postinstall) are "not yet covered by allowScripts" and points at `npm install-scripts approve`. It did not fail anything here, but a later npm major may block install scripts by default; `@swc/core` would then need approval in CI. `@parcel/watcher` comes with codegen 8 as a peer.
- Only Linux x64 was run; the six cell matrix (macOS, Windows) and the arm runners were not. `@parcel/watcher` and `@swc/core` have native binaries.
- `npm ci` on Node 22 and 24 used a lockfile generated by npm 10.9.9; a lockfile generated by npm 11 was not compared.
- The pins are exact for codegen, client-preset, graphql and hey-api here, but the root uses caret ranges; the lockfile is what actually pins transitive `@graphql-codegen/*` plugin versions.
- `openapi-typescript` with TS 6 was checked on one small spec; its TS compiler API use may break on constructs not in the sample.

## Files (all in the scratch dir)

`setup.mjs` generates the five projects (`g16`, `g17`, `oat-plain`, `oat-override`, `hey`); `run-cg.sh`, `run-oas.sh`, `run-tsc-oas.sh`, `run-tol.sh`, `run-tol2.sh` are the runners; `gql/` and `oas/` hold the fixtures and configs; `results/` holds the generated outputs of each cell.
