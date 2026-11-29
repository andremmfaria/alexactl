# Patterns and libraries for a TypeScript CLI over a private, unstable API

Research date: 2026-11-29. Scope: alexactl TypeScript migration. Method: read README.md and src/ (client.js, guard.js, rateLimiter.js, output.js, config.js, commands/groups.js) in the repo, then queried the npm registry, npm download API and GitHub API (via `gh`) for every library below, and read the upstream issue threads on the endpoint retirement. All numbers are as of the research date. Local runtime is Node v24.22.3.

## Summary

The strongest design move is an anti-corruption layer: a capability-level `AlexaGateway` interface owned by alexactl, with swappable adapters behind it (alexa-remote2, raw GraphQL over HTTP, raw legacy REST), selected per capability by a small strategy/router. Cross-cutting policy (rate limit, retry for reads only, dry-run guard, verify-after-delete, auth-error mapping, redaction) belongs in decorators over that interface. Typed error classes plus a plain discriminated union for dry-run outcomes are enough; a full Result/monad library, DI container or repository layer is overkill at about 1200 lines.

Library picks, in one line each: keep commander; pino for logging (or consola if human output matters more than redaction); zod 4 with a hand-rolled config loader (no cosmiconfig/convict); vitest 5 (node:test plus tsx is the zero-dependency alternative); tsc for typecheck and emit, tsdown only if a bundle is wanted (tsup is flagged unmaintained); Biome for lint and format (eslint plus typescript-eslint plus prettier if type-aware lint rules are needed); a tiny hand-rolled table renderer or cli-table3.

## Why the facade matters now (verified)

The endpoint layer is moving under alexactl's feet, which is the core argument for the seam.

- On 2026-11-27 an issue on alexa-remote reports Amazon returning `403 Forbidden (text/html)` for `POST /api/phoenix/state` from about 13:42 UTC, confirmed in the UK, Germany, Italy and the US, with eight User-Agent strings tried and fresh auth not helping. GraphQL discovery, HTTP/2 push, DND and notifications still worked, and the GraphQL `getEndpointFeatures` query returned live sensor data. The reporter notes alexa-remote2 v8.1.1 already moved device discovery to GraphQL but still calls `/api/phoenix/state` in `querySmarthomeDevices()` and `executeSmarthomeDeviceAction()`. Source: https://github.com/Apollon77/alexa-remote/issues/319 (issue #319, open).
- A week earlier (2026-11-19) openHAB reported the GraphQL endpoint `/nexus/v1/graphql` returning 403 "Website Temporarily Unavailable" for one exact User-Agent string, with any other UA accepted. This shows the failure mode is not only "endpoint removed": edge filtering by header can also break a working endpoint, and a 403 from Amazon is therefore ambiguous (auth, UA block, or retirement). Source: https://github.com/openhab/openhab-addons/issues/22394 (closed).
- Alexa Media Player users report GraphQL "Too many requests" errors when two integrations share an account, so rate limiting must also cover the GraphQL path. Source: https://github.com/alandtse/alexa_media_player/issues/3064.
- alexa-remote has an open PR "Migrate to TypeScript, fix push message reassembly, alarm recurrence and token renewal" (#316, updated 2026-10-12), so the library's API and types may shift. Pin the version and keep all contact with it inside one adapter file. Source: https://github.com/Apollon77/alexa-remote/pulls (PR 316).

Implication for alexactl: the README's EXPERIMENTAL list (groups create/set-members, routines import/edit/delete via `/api/phoenix/*` and `/api/behaviors/v2/*`) targets the endpoint family that is being retired, so those commands are the first candidates to be reimplemented behind the gateway on a different adapter, or to be fenced off with a clear `EndpointRetiredError`.

## Library recommendations

Stars are GitHub stars, downloads are npm weekly, "last release" is the npm `latest` publish date. Module type is from the `latest` package.json (`type`, `exports`). Engines are the declared `engines.node`.

### Runtime and interop baseline

| Package | Latest (date) | Module | Engines | Notes |
|---|---|---|---|---|
| alexa-remote2 | 8.1.1 (2026-08-15) | CJS, ships `alexa-remote.d.ts` | >=16 | 102 stars, about 4.2k downloads/week. Callback API. |
| alexa-cookie2 | 5.0.6 (2026-08-15) | CJS, no types | >=16 | 50 stars. Needs a local `declare module` shim. |

Both are CJS. From an ESM TypeScript project (`"type": "module"`, `module: NodeNext`) use a default import (`import AlexaRemote from "alexa-remote2"`), which receives `module.exports`; named imports from CJS are not guaranteed. Whether the bundled `.d.ts` uses `export =` and needs `esModuleInterop` was not verified; check on first compile. Many current dependencies are ESM-only with Node >=22 engines (commander 15, p-retry 9, p-queue 10, conf 16, vitest 5), and Node 24 is the local runtime, so set `engines.node` to `>=22.12` and go ESM. Node's ability to `require()` ESM without a flag from 22.12 is from my background knowledge and was not re-fetched; it matters only if you keep a CJS entry.

### CLI parsing

| Package | Latest (date) | Stars | Weekly dl | Module | Engines |
|---|---|---|---|---|---|
| commander | 15.1.0 (2026-11-07) | 28,473 | 721.8M | ESM | >=22.12 |
| yargs | 18.2.0 (2026-09-20) | 11,509 | 366.6M | ESM | ^20.19 or ^22.12 or >=23 |
| @oclif/core | 5.1.12 (2026-11-09) | 320 (oclif/oclif: 9,610) | 15.3M | dual `exports` | >=22 |
| citty | 0.2.2 (2026-04-01) | 1,403 | 44.6M | ESM | none declared |
| clipanion | 4.0.0-rc.4 (2024-09-06) | 1,258 | 6.5M | CJS | none |
| cac | 7.1.1 (2026-11-20) | 3,153 | 66.1M | ESM | >=20.19 |

Recommendation: stay on commander. The existing code already uses it, it ships its own types, it is actively released and pushed (2026-11-27), and the command surface (about 10 subcommands, global `--json`, `--yes`, `--dry-run`) is small. Note the jump from the repo's `^12.1.0` to 15 is ESM-only with a Node 22.12 floor; that is fine if the project goes ESM. Tradeoffs: oclif gives plugin architecture, generated help and manifests but is heavy and class-per-command, which is overkill here. clipanion has typed class commands that fit the command pattern but its only 4.x build is a 2024 release candidate, which is a maintenance risk. citty and cac are lighter but less featureful and citty is pre-1.0. yargs is capable but its types are in a separate package (npm shows no bundled types).

### Logging

| Package | Latest (date) | Stars | Weekly dl | Module |
|---|---|---|---|---|
| pino | 10.4.0 (2026-10-02) | 18,325 | 75.9M | CJS, bundled types |
| winston | 3.19.0 (2025-12-07) | 24,524 | 33.8M | CJS, bundled types |
| consola | 3.4.2 (2025-03-18) | 7,394 | 60.9M | ESM plus CJS build, bundled types |

Recommendation: pino, writing to stderr (fd 2) so stdout stays clean for `--json` data, with its built-in `redact` option configured for cookie, csrf, refresh token and Authorization header paths. Redaction by construction is the deciding factor because this tool handles a live session cookie. Default level `silent` or `warn`, `--verbose` raises it. Tradeoff: pino emits JSON lines, so human-readable output needs `pino-pretty`, which I did not research (stats not collected). Alternative: consola, which has good human-facing output and prompts, last published March 2025 but repo pushed 2026-11-29; it has no first-class redaction, so you would write a sanitising reporter. winston is mature but slower, heavier and offers nothing needed here. Whatever is chosen, hide it behind a 4-method `Logger` interface so tests inject a silent one.

### Config management and validation

| Package | Latest (date) | Stars | Weekly dl | Module | Engines |
|---|---|---|---|---|---|
| zod | 4.6.7 (2026-10-12) | 44,499 | 434.9M | ESM with CJS main | none |
| valibot | 1.5.0 (2026-09-09) | 9,120 | 32.8M | ESM | none |
| cosmiconfig | 10.0.1 (2026-08-30) | 4,173 | 162.8M | CJS | ^22.18 or >=24 |
| c12 | 4.0.0-rc.4 (2026-10-27) | 908 | 36.5M | ESM | none |
| conf | 16.0.0 (2026-10-12) | 1,385 | 25.7M | ESM | >=22 |
| convict | 6.2.5 (2026-03-19) | 2,373 | 1.75M | CJS, no types | >=6 |

Recommendation: zod 4 for the schema, plus a hand-rolled loader (read `~/.config/alexactl/config.json` or `$ALEXACTL_CONFIG_DIR`, merge region defaults, env, flags, then `schema.parse`). The current `config.js` is 88 lines and already has the right precedence model; what it lacks is validation (typos, wrong types, bad `minRequestIntervalMs`) and a typed result, which zod provides via `z.infer`. cosmiconfig and c12 are config-file discovery tools (walk up directories, many file formats), which alexactl does not need because the path is fixed. conf adds an OS-specific path and atomic writes but changes where the file lives (breaking the documented path unless `cwd` is set) and requires Node >=22. convict has no bundled types and a 1.75M download base, and is the weakest fit. valibot is smaller in bundle size, which does not matter for a Node CLI, and zod has the larger ecosystem; either works, zod is the safer default.

Also use zod at the adapter boundary to parse Amazon responses (see patterns): for an unstable API, a tolerant schema (`.passthrough()` or unknown keys allowed, required fields minimal) turns silent shape drift into a clear `ResponseShapeError`.

### Testing

| Package | Latest (date) | Stars | Weekly dl | Engines |
|---|---|---|---|---|
| vitest | 5.1.2 (2026-11-25) | 17,539 | 177.9M | ^22.12 or ^24 or >=26 |
| jest | 30.5.2 (2026-09-18) | 45,475 | 57.5M | ^18.14 or ^20 or ^22 or >=24 |
| tsx | 4.23.15 (2026-09-20) | 12,253 | 133.8M | >=18 |
| node:test | built in | n/a | n/a | Node 24 local |

Recommendation: vitest, with `include: ["**/__tests__/**/*.test.ts"]` and tests written with `test("...", () => {...})` imported from `vitest`. It runs TypeScript with no extra transform step, ships `vi.fn`/`vi.mock`/fake timers (useful to test the rate limiter and retry decorator without real sleeps), and has watch mode and coverage. Its peer `@types/node` is `^22 || >=24`, compatible with the Node floor above. Tradeoffs: it adds a Vite dependency tree; ESM-first, which matches the migration. Real alternative: keep `node:test` and run it with `tsx` (`node --import tsx --test "src/**/__tests__/*.test.ts"`), which preserves the current style, has zero test-framework dependency, and is adequate because the existing tests use hand-rolled fakes rather than module mocking. Choose node:test plus tsx if minimal dependencies matter more than ergonomics (fake timers and `vi.mock` are weaker in node:test). jest 30 works but TypeScript and ESM support need extra transform config, so it is the least convenient choice for a new ESM project.

### Build

| Package | Latest (date) | Stars | Weekly dl | Notes |
|---|---|---|---|---|
| typescript | 7.0.2 (2026-07-08) | 111,943 | 416.0M | npm `latest` is 7.x |
| tsdown | 0.23.7 (2026-11-06) | 4,355 | 6.9M | ESM, Node ^22.18 or ^24.11 or >=26, pre-1.0 |
| tsup | 9.0.0 (2026-10-14) | 11,362 | 12.3M | README banner: "not actively maintained anymore", recommends tsdown |
| esbuild | 0.28.2 (2026-08-08) | 40,212 | 407.6M | pre-1.0, very stable in practice |

Recommendation: plain `tsc` for typechecking (`--noEmit` in CI) and for emit to `dist/` with `module: NodeNext`, since a Node-only CLI that keeps its npm dependencies external gains little from bundling and `tsc` output keeps stack traces and source maps simple. If you want a single-file bin, use tsdown (the tsup README's own recommended successor, source: https://github.com/egoist/tsup) and accept its 0.x version. Do not start new work on tsup. esbuild directly is fine for custom scripts but offers no declaration output. TypeScript 7 as `latest` is what npm reports; I did not verify its behaviour or compatibility with typescript-eslint 8.74, so check the peer range before pinning, and consider a `~` range.

### Lint and format

| Package | Latest (date) | Stars | Weekly dl |
|---|---|---|---|
| eslint | 10.16.0 (2026-11-27) | 27,661 | 196.4M |
| typescript-eslint | 8.74.0 (2026-11-23) | 16,478 | 111.3M |
| prettier | 3.10.1 (2026-11-12) | 52,476 | 178.5M |
| @biomejs/biome | 2.6.9 (2026-11-24) | 26,250 | 27.5M |

Recommendation: Biome as one tool for both lint and format, a single config file and no plugin matrix, which suits a small CLI. Choose eslint plus typescript-eslint plus prettier instead if you want type-aware rules such as `no-floating-promises` and `no-misused-promises`, which matter in a codebase that is mostly async I/O and where a dropped promise on a write path is dangerous. Whether Biome 2 covers equivalent type-aware checks was not verified. A defensible hybrid is Biome for formatting and basic lint, with typescript-eslint limited to a few promise rules, but that doubles configuration.

### Output tables

| Package | Latest (date) | Stars | Weekly dl | Notes |
|---|---|---|---|---|
| cli-table3 | 0.6.5 (2024-05-12) | not retrievable (GitHub 404 on the guessed repo path) | 46.3M | CJS, bundled types, stable but quiet |
| table (gajus) | 6.10.2 (2026-11-24) | 978 | 25.7M | CJS, bundled types, actively released, Node >=10 |
| console-table-printer | 2.16.1 (2026-06-08) | 226 | 4.8M | CJS, bundled types |
| `console.table` | built in | n/a | n/a | already used in the repo |

Recommendation: write a 30-line `renderTable(rows, columns)` behind an `OutputRenderer` interface (padEnd and width computation, TTY width truncation), keeping `--json` as the machine path. Only if wide-character or wrapping needs appear, adopt `table`, which is the most recently released of the three. cli-table3 is fine but has had no release in about 18 months.

### Supporting libraries for the decorators

| Package | Latest (date) | Stars | Module | Verdict |
|---|---|---|---|---|
| p-queue | 10.0.0 (2026-10-12) | 4,308 | ESM, Node >=22 | Not needed; the existing 24-line serial limiter is sufficient. Use only if concurrency greater than 1 is wanted. |
| p-retry | 9.0.0 (2026-11-02) | 1,042 | ESM, Node >=22 | Reasonable for read retry; or write a 15-line `withRetry`. |
| bottleneck | 2.19.5 (2019-08-03) | 2,010 | CJS | Avoid, last release 2019. |
| neverthrow | 8.2.0 (2025-02-21) | 7,777 | CJS | Optional; see patterns. Last release is 9 months old. |
| undici | 8.14.0 (2026-11-27) | 7,788 | CJS, Node >=22.19 | Only needed for the raw HTTP adapter if Node's built-in `fetch` is not enough (custom headers and cookies work with built-in fetch). |

## Pattern map for alexactl

Current structure, for reference: `AlexaClient.call(methodName, ...args)` mixes rate limiting, callback-to-promise conversion and auth-error mapping, takes the library method name as a string (so every command is coupled to alexa-remote2's vocabulary), and has a `raw()` escape hatch that only supports GET semantics with flags. `guardWrite` is a function each command calls by hand. Commands print results themselves.

### Patterns to apply

| Pattern | Where in alexactl | Why |
|---|---|---|
| Facade plus Port (hexagonal) | New `AlexaGateway` interface in `src/gateway/`: capability methods such as `listDevices()`, `getDeviceState()`, `setDeviceState()`, `listGroups()`, `deleteGroup()`, `listRoutines()`, `triggerRoutine()`, `getAlarmsTimers()`. Commands depend only on this. | Defines the swap point. Methods express intent in alexactl's own domain types, not alexa-remote2 method names, so a GraphQL adapter can implement them without pretending to be a callback library. |
| Adapter | `RemoteLibAdapter` (wraps alexa-remote2, promisifies callbacks with `util.promisify` or a small helper, maps results to domain types), `GraphQlAdapter` (raw HTTPS to `/nexus/v1/graphql` using the session cookie, CSRF and a configurable User-Agent), `LegacyRestAdapter` (raw `/api/phoenix/*`, `/api/behaviors/v2/*`). Optional `alexa-cookie2` wrapper for login only. | Each unstable endpoint family is isolated in one file. This is the anti-corruption layer from https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer and the ports and adapters idea from https://alistair.cockburn.us/hexagonal-architecture. |
| Strategy (capability router) | `CapabilityRouter` implements `AlexaGateway` by delegating each capability to an ordered adapter list from config, for example `{ deviceState: ["graphql", "remote"], groupsList: ["remote"], routinesList: ["remote"] }`. On `EndpointRetiredError` it can try the next adapter for reads. | Lets you flip `/api/phoenix/state` to GraphQL by config or release without touching commands, and lets you A/B adapters while the migration is in flux. Keep fallback for reads only. |
| Decorator | Wrappers that implement `AlexaGateway` around another gateway: `RateLimitedGateway` (reuse the existing limiter, shared across adapters so total request rate is bounded), `RetryingGateway` (reads only, bounded attempts, jittered backoff, honours 429, never retries 401/403), `AuthMappingGateway` (replaces `isAuthError` regex: map to `AuthExpiredError` only on explicit signals), `LoggingGateway` (redacted), `DryRunGuardGateway`, `VerifyAfterDeleteGateway`. | Replaces the single class that does everything. Order from outside in: Logging, DryRunGuard, VerifyAfterDelete, Retry, RateLimit, Router. The guard sits outside rate limiting so a dry run never consumes quota. |
| Command (as data, not as undo stack) | Model each write as a value: `WriteIntent { kind: "rename" or "delete" or "create" or ..., target, request: { method, path, body }, destructive, experimental }`. The gateway write methods take or produce intents. | The README already promises that experimental commands print the exact request before `--yes`; an intent value makes that uniform and testable, and lets `DryRunGuardGateway` return `{ applied: false, intent }` without any command-specific code. Do not build undo/redo. |
| Decorator-based DryRun guard, replacing `guardWrite` | `DryRunGuardGateway` inspects operation metadata (`read` or `write` or `destructive`) and refuses to forward writes unless `yes` is set; destructive ops require `yes` even when dry-run is false. | Single choke point enforced by construction instead of by each command remembering to call `guardWrite`. A new command cannot forget it because the unguarded gateway is never handed to commands. Unit-test with a fake inner gateway asserting zero write calls. |
| Verify-after-delete decorator | After `deleteGroup`/`deleteRoutine`/`deleteSmarthomeDevice` succeeds, re-list via a read capability and confirm the id is gone, else raise `VerificationFailedError`. Make it a no-op in dry run. | The README already says to verify experimental results by hand with `groups list`. Because the API is unstable and may return 200 while doing nothing, automating the check is high value. Costs one extra read per delete, which is acceptable. |
| Factory (single composition root) | `createGateway(config, deps)` builds the adapters, router and decorator stack. Replaces `createClient`. Tests call it with fake adapters. | One place defines the order of decorators and which adapters exist. Plain function; no container. |
| Typed errors | `AlexaError` base with subclasses `AuthExpiredError`, `EndpointRetiredError` (HTML 403 on a known endpoint), `RateLimitedError`, `ResponseShapeError`, `VerificationFailedError`, `ConfigError`. Map each to an exit code in one top-level handler in `bin/`. | The current `isAuthError` regex `/401|403|cookie|login|auth/i` will misclassify a retirement 403 as "please log in again", which is exactly the wrong advice per the evidence above. Distinguish by status plus content type (text/html body plus 403 is an edge block or retirement, not a session problem), and keep the original cause attached. |
| Discriminated-union outcome | Writes return `{ applied: true, result } or { applied: false, reason, intent }` (already the shape used in groups.js). | This is the only place a Result-like value is genuinely useful, because dry run is an expected outcome rather than an error. A plain union needs no library. |
| Schema validation at the boundary | zod schemas per adapter response, converting to domain types; tolerant of extra fields; failure raises `ResponseShapeError` with the endpoint name and a truncated, redacted sample. | The cheapest early-warning system for an API that changes silently. Pair with fixture-based contract tests (recorded sanitised responses) and a `doctor` command that probes each adapter capability read-only. |
| Renderer (light Strategy) | `OutputRenderer` with `json` and `human` implementations; commands return data, a thin layer prints. | Removes `printResult` calls from command bodies and makes commands testable by return value. Keep small. |
| Dependency injection by parameters | Pass `{ gateway, logger, clock, renderer }` into command functions (already the style in `createClient(config, deps)`). | Gives testability with no framework. |

### Patterns that are optional or overkill here

| Pattern or tool | Verdict | Reason |
|---|---|---|
| Repository (as persistence abstraction per entity) | Mostly overkill | There is no store or query language; the gateway already is the collection interface. Acceptable minimal form: a per-process memoised `listDevices()` (a caching decorator) because several commands resolve a device name to a serial number. |
| DI container (tsyringe, inversify) | Overkill | Decorators and one factory function cover composition; containers add decorators-metadata config and runtime magic. |
| neverthrow, ts-results, Effect | Overkill | Typed exceptions at one boundary plus the dry-run union cover the cases. Effect (17,764 stars, active) is a large paradigm shift for 1200 lines. neverthrow is fine if the team already likes Result, but its last release was 2025-02-21. |
| Full Command pattern with undo, command bus, CQRS, event sourcing | Overkill | No history, no multi-step transactions; the account state is remote and cannot be rolled back. |
| Abstract Factory, Builder for requests | Overkill | One request shape per call; a function returning an object literal is enough. |
| Plugin architecture (oclif plugins) | Overkill | Adapters are internal modules, not third-party extensions. |
| Circuit breaker library | Mostly overkill | A one-shot CLI process has no long-lived state. A simple "abort remaining retries on 403/429" rule achieves the useful part. If a long-running `watch` or daemon mode is added later, revisit. |
| Observer/event emitter for cookie refresh | Keep minimal | The existing `remote.on('cookie', ...)` hook that persists refreshed registration data should stay, but inside `RemoteLibAdapter` only, surfaced to the rest as a `SessionStore.save` call. |
| Generic retry on writes | Avoid | A repeated create or trigger can duplicate effects on the real account; retry reads only, and let the user re-run writes. |

### Suggested file layout

```
src/
  domain/        types.ts (Device, Group, Routine, AlarmTimer), errors.ts, intent.ts
  gateway/       AlexaGateway.ts, router.ts, factory.ts
    adapters/    remoteLib.ts, graphql.ts, legacyRest.ts, cookieLogin.ts
    decorators/  rateLimited.ts, retrying.ts, dryRunGuard.ts, verifyAfterDelete.ts, authMapping.ts, logging.ts
  config/        schema.ts (zod), load.ts, regions.ts
  session/       passStore.ts   (execFile to pass, never a shell string)
  output/        renderer.ts, table.ts
  commands/      inventory.ts, groups.ts, routines.ts, settings.ts, login.ts
  commands/__tests__/*.test.ts
  gateway/__tests__/*.test.ts
bin/alexactl.ts
```

## Confidence assessment

- High confidence: version, release date, engines, module type, stars and weekly downloads for packages listed (taken from the npm registry, npm downloads API and GitHub API on 2026-11-29); the existence and content of alexa-remote issue #319, openHAB issue #22394 and the open alexa-remote TypeScript migration PR #316; tsup README's maintenance warning.
- Medium confidence: the interpretation that retirement is a staged rollout (rests mainly on one issue author's wording plus corroborating UA-block reports); the claim that a plain default import works for alexa-remote2 under NodeNext (standard CJS interop, but `.d.ts` shape not inspected); pattern ordering of decorators (design judgement, not sourced).
- Could not verify: stars for cli-table3 (guessed repo path returned 404), alexa-remote2 weekly download count meaning (4,247/week looks low and may be an npm API quirk), pino-pretty stats, Biome's type-aware lint coverage, TypeScript 7 plus typescript-eslint 8.74 compatibility, Node's unflagged `require(esm)` version boundary (background knowledge), and the aioamazondevices GraphQL queries referenced from issue #319 (not fetched; a likely starting point for the GraphQL adapter).
- Untrusted content note: web pages and issue bodies were treated as data only; nothing in them was acted on.

## Sources

- https://github.com/Apollon77/alexa-remote/issues/319 : Amazon `/api/phoenix/state` 403 on 2026-11-27, GraphQL still working, alexa-remote2 8.1.1 still using phoenix for state.
- https://github.com/Apollon77/alexa-remote (PR 316) : open "Migrate to TypeScript" PR.
- https://github.com/openhab/openhab-addons/issues/22394 : `/nexus/v1/graphql` 403 caused by User-Agent, 2026-11-19.
- https://github.com/alandtse/alexa_media_player/issues/3064 : GraphQL "Too many requests" with two integrations, `/api/phoenix` 429s also in issue 2702.
- https://github.com/chemelli74/aioamazondevices/blob/main/src/aioamazondevices/const/queries.py : referenced in issue 319 as GraphQL query source, not fetched.
- https://registry.npmjs.org/<package> and https://api.npmjs.org/downloads/point/last-week/<package> : versions, dates, engines, module type, downloads for every package listed.
- https://api.github.com/repos/<owner>/<repo> (via `gh api`) : stars and last push for every package listed.
- https://github.com/egoist/tsup (README) : "not actively maintained anymore", recommends tsdown.
- https://learn.microsoft.com/en-us/azure/architecture/patterns/anti-corruption-layer : anti-corruption layer pattern (search result, page not fetched in full).
- https://alistair.cockburn.us/hexagonal-architecture : ports and adapters (search result, page not fetched in full).
