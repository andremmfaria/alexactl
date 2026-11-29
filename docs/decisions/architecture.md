# ADR 0001: Architecture of the TypeScript rewrite of alexactl

Status: proposed. Date: 2026-11-29. Author role: Thinker. Inputs: docs/research/patterns-and-libs.md and docs/research/alexa-api-fixes.md (both untrusted researcher output, claims that matter re-checked below), README.md, src/ and bin/ of the current JS.

Status note (added after the build, see ../architecture.md for the code as built): the build differs from this plan in these places. The decorator chain also has Audit and Snapshot layers (Logging, Audit, DryRunGuard, Snapshot, VerifyAfterDelete, Retry, RateLimit). There is no `CapabilityRouter`, `legacyRest.ts` or `http.ts`; `RemoteLibAdapter` owns the reads and exposes a `Transport` that the GraphQL and behaviors adapters use, and there is no write fallback. `setGroupMembers` takes ADD, REMOVE or REPLACE (default ADD, one id per call), not REPLACE only, and returns `WriteOutcome<RawResult>`. The entry point is `src/index.ts`, compiled to `dist/index.js` (it was `bin/alexactl.js` until the entry point move). `engines.node` is `>=22.18`, not `>=24`. The `test` script is `node --experimental-vm-modules node_modules/jest/bin/jest.js` and does not run the typecheck. `doctor --record` is not built. The Agent postfix is `Agent/alexactl` without a version.

## 1. Problem restated

alexactl is about 1100 lines of CommonJS that drives Amazon's private Alexa API through alexa-remote2. It must become a TypeScript ESM package with a fixed toolchain (Jest, Prettier, ESLint recommended, @tsconfig/node26, config in package.json) and a facade. The hard part is not the toolchain, it is that the thing being wrapped is moving: the endpoint family under `/api/phoenix/*` is being retired, some of the current EXPERIMENTAL calls target paths that are wrong, and a 200 from Amazon is frequently not success. The architecture therefore has to make three things cheap: swapping the transport behind a capability, enforcing write safety in one place that commands cannot bypass, and proving that a write took effect.

## 2. Assumptions

Stated: single process, short-lived CLI, about 25 operations, one user, no persistence of its own beyond the `pass` session entry and a small config file. Hidden, and challenged:

- "alexa-remote2 is the transport." Only partly true. Its 8.1.1 device listing already uses GraphQL, but state and control still hit `/api/phoenix/state`, which returned 403 on 2026-11-27 (alexa-remote issue 319). Group create, routine write and device forget are not in the library at all. So at least two transports exist from day one: the library, and raw authenticated HTTP (GraphQL and REST) reusing the library's session. This is the real justification for the seam, not abstract purity.
- "A 403 means log in again." False. The research shows 403 can be retirement or User-Agent filtering. Error classification must use status plus content type plus endpoint, and the facade must not collapse them.
- "Dry-run is an error path." No, it is an expected outcome. It belongs in the return type, not in exceptions.
- "A successful delete is a successful HTTP call." False per the research (phoenix DELETE returns success and does nothing; GraphQL returns errors under HTTP 200; group REMOVE with several ids removes one). Success of a write is a property of a later read.

## 3. Decision summary

| Area | Decision |
|---|---|
| Facade | `AlexaGateway`, one interface composed of four capability ports: `DeviceCapability`, `SmartHomeCapability`, `RoutineCapability`, `NotificationCapability`. Commands receive only a gateway. |
| Patterns adopted | Facade, Ports and Adapters (anti-corruption layer), Decorator (as typed interceptors), Strategy (static capability router), Factory function (composition root), discriminated-union outcome, typed error hierarchy, dependency injection by parameter, operation registry (lightweight Command-as-data). |
| Patterns rejected | Repository, DI container, Result/monad library, full Command with undo, CQRS or bus, circuit breaker, Builder or Abstract Factory, plugin system, Singleton, caching decorator (for now). |
| CLI | commander 15 (ESM). |
| Logging | pino 10, to stderr, with `redact`; pino-pretty as an in-process stream on a TTY. |
| Config | cosmiconfig 10 to load the fixed file, zod 4 to validate and type it. |
| Validation | zod 4, also at the adapter boundary for Amazon responses. |
| Jest | Jest 30 with `@swc/jest`, ESM mode, run with `NODE_OPTIONS=--experimental-vm-modules`. Types checked by `tsc --noEmit`, not by the transformer. |
| TypeScript | Pin `typescript@~6.0` (not 7.x, see risk R1). |
| Lint and format | ESLint 10 flat config with `@eslint/js` recommended and `typescript-eslint` recommended; Prettier config under `prettier` in package.json. |

## 4. The facade: `AlexaGateway`

### 4.1 Shape

The facade is the single type commands depend on. It hides: which transport serves a capability, session loading and refresh persistence, rate limiting, retry, dry-run, verification, error classification and logging. It speaks alexactl's domain types (defined in `src/utils/types.ts`), never alexa-remote2 method names or Amazon response shapes.

It is a composition of narrow ports so that a command, an adapter and a test fake each depend on only what they use (interface segregation), while the composition root still hands out one object.

```ts
// src/utils/types.ts (excerpt, illustrative)
export type WriteOutcome<T> =
  | { applied: true; result: T }
  | { applied: false; reason: SkipReason; preview: PlannedRequest[] };

export interface DeviceCapability {
  listDevices(): Promise<Device[]>;                       // echo devices and smart home endpoints, one domain list
  renameDevice(id: DeviceId, name: string): Promise<WriteOutcome<void>>;
  setVolume(id: DeviceId, level: number): Promise<WriteOutcome<void>>;
  setDoNotDisturb(id: DeviceId, on: boolean): Promise<WriteOutcome<void>>;
  speak(id: DeviceId, text: string, mode: "speak" | "announce"): Promise<WriteOutcome<void>>;
  forgetEndpoint(id: EndpointId): Promise<WriteOutcome<void>>;   // destructive, verified
}

export interface SmartHomeCapability {
  listGroups(): Promise<Group[]>;
  createGroup(name: string, members: EndpointId[]): Promise<WriteOutcome<Group>>;
  setGroupMembers(id: GroupId, members: EndpointId[]): Promise<WriteOutcome<Group>>;  // REPLACE semantics
  deleteGroup(id: GroupId): Promise<WriteOutcome<void>>;                               // destructive, verified
}

export interface RoutineCapability {
  listRoutines(): Promise<Routine[]>;
  getRoutine(id: RoutineId): Promise<Routine>;
  triggerRoutine(id: RoutineId, deviceId: DeviceId): Promise<WriteOutcome<void>>;
  saveRoutine(routine: RoutineDraft): Promise<WriteOutcome<Routine>>;   // create when id absent, else full PUT
  deleteRoutine(id: RoutineId): Promise<WriteOutcome<void>>;            // destructive, verified
}

export interface NotificationCapability {
  listAlarmsAndTimers(): Promise<Notification[]>;
  createNotification(draft: NotificationDraft): Promise<WriteOutcome<Notification>>;
  deleteNotification(id: NotificationId): Promise<WriteOutcome<void>>; // destructive, verified
}

export interface AlexaGateway
  extends DeviceCapability, SmartHomeCapability, RoutineCapability, NotificationCapability {}
```

Session operations (`login`, `login check`) are deliberately not on the gateway. Login happens before a session exists and uses a different collaborator (`SessionStore` plus the cookie proxy). Putting it on the facade would force every fake to implement it and every decorator to special-case it.

Three semantic decisions inside the interface, each driven by the API research:

- `forgetEndpoint` takes an endpoint id (`amzn1.alexa.endpoint.<uuid>`), not an applianceId. The domain `Device` carries both identifiers; the adapter chooses the right one. This removes the `[object Object]` bug and the `#` fragment truncation bug from the command layer entirely.
- `setGroupMembers` is REPLACE at the facade. The adapter implements it as one REPLACE call (not N ADD or REMOVE calls with one id each, which are the unreliable path) and carries Echo members through. Delta commands in the CLI compute the new full list from `listGroups()`.
- `saveRoutine` takes a domain `RoutineDraft`. The read-shape to write-shape conversion (stringified `triggerJson`, `sequenceJson`, validate call) is adapter business. `routines export` emits the domain shape, so a file round-trips regardless of transport.

### 4.2 Operation registry

A single constant in `src/utils/types.ts` declares, for every gateway method, its kind and whether it needs verification:

```ts
export const OPERATIONS = {
  listDevices:     { kind: OpKind.Read },
  renameDevice:    { kind: OpKind.Write },
  forgetEndpoint:  { kind: OpKind.Destructive, verify: "deviceAbsent" },
  deleteGroup:     { kind: OpKind.Destructive, verify: "groupAbsent" },
  // ...one row per method
} as const satisfies Record<keyof AlexaGateway, OperationMeta>;
```

`satisfies Record<keyof AlexaGateway, ...>` makes the compiler fail when someone adds a gateway method without classifying it. That is the mechanism that makes "a new command cannot forget the guard" true by construction rather than by convention. This is the part of the Command pattern worth keeping: the operation as data.

## 5. Other patterns: adopt or reject

Each verdict names the property of this problem that decides it.

| Pattern | Verdict | Deciding property |
|---|---|---|
| Ports and Adapters, anti-corruption layer | Adopt | Three real transports (alexa-remote2, GraphQL, legacy REST) already exist and the legacy one is dying. Amazon's field names and quirks (`legacyAppliance`, JSON-string payloads, member lists as applianceIds) must not leak. |
| Adapter (concrete) | Adopt | `RemoteLibAdapter` converts a callback CJS library to promises and domain types; `GraphQlAdapter` and `LegacyRestAdapter` are raw HTTP. Each unstable endpoint family lives in one file. |
| Decorator | Adopt, implemented as interceptors | The cross-cutting policies (log, dry-run, verify, retry, rate limit) are orthogonal and must be orderable and individually testable. Hand-writing 25 forwarding methods per decorator is the cost; avoided by one `intercept(gateway, fn)` helper using a Proxy keyed on `OPERATIONS`, with the interceptor typed as `(op, args, next) => Promise<unknown>`. |
| Strategy (capability router) | Adopt, minimal | Which adapter serves a capability must change by config or release without touching commands (state and device ops moving off phoenix). Static ordered list per operation, fallback only for reads and only on `EndpointRetiredError`. No dynamic scoring, no health tracking. |
| Factory / composition root | Adopt | One function `createGateway(config, deps)` owns adapter construction and decorator order. Tests call it with fake adapters. Plain function. |
| Discriminated-union outcome | Adopt | Dry-run is an expected outcome and must be visible in the type so the renderer cannot print "deleted" for a skipped delete. |
| Typed error hierarchy | Adopt | Distinct operator advice per failure (section 7). |
| Dependency injection by parameter | Adopt | `{ gateway, logger, clock, renderer }` passed to command functions. Gives testability and the Jest fakes needed, with no framework. |
| Renderer (light Strategy) | Adopt, tiny | Commands return data; a `human` or `json` renderer prints. Lives in `src/cli/render.ts`. Hand-rolled table, no table library. |
| Repository | Reject | No store, no query language. The gateway already is the collection interface. |
| DI container (tsyringe, inversify) | Reject | Needs decorator metadata or runtime magic for a graph of about 10 objects built in one function. |
| Result/Either library (neverthrow, Effect) | Reject | Exceptions are the right channel for the six failure classes, and the one expected non-error outcome is already a union. neverthrow's last release is nine months old and Effect is a paradigm shift for this size. |
| Full Command with undo, bus, CQRS, event sourcing | Reject | Account state lives in Amazon and cannot be rolled back; there is no history or multi-step transaction. |
| Circuit breaker | Reject | Process lives seconds. The equivalent useful rule (abort remaining retries on 403 or 429) is two lines in the retry interceptor. Revisit if a daemon mode appears. |
| Builder, Abstract Factory | Reject | One request shape per call. Object literals. |
| Plugin architecture | Reject | Adapters are internal modules, not third-party extensions. |
| Singleton | Reject | Hidden global state defeats the injected limiter and logger. |
| Caching decorator | Reject for now | Verify-after-delete must bypass any cache, and a one-shot CLI mostly lists once. Name-to-id resolution inside a single command can memoize locally. Revisit if profiling shows duplicate lists. |
| Observer for cookie refresh | Keep inside one adapter only | `remote.on("cookie", ...)` stays in `RemoteLibAdapter` and calls `SessionStore.save`. Not a general event system. |

Steelman of the rejected simplicity: for 25 operations, hand-written decorator classes would be more greppable than a Proxy. Counter: the Proxy interceptor is about 25 lines, is covered by the `satisfies Record<keyof AlexaGateway>` compile check, and the alternative is 5 decorators times 25 forwarding methods that drift. Where the Proxy proves too opaque in debugging, fall back to explicit classes for that one decorator; the interface does not change.

## 6. Decorator composition: dry-run, verify-after-delete, rate limit

Order, outside in:

```
Logging -> DryRunGuard -> VerifyAfterDelete -> Retry (reads only) -> RateLimit -> CapabilityRouter -> adapters
```

Reasoning for each placement, because the order is the design:

- Logging outermost, so it records what the user asked for, including dry-run skips, with redaction applied at the logger (section 8.2).
- DryRunGuard sits above everything that costs quota or touches the network. A skipped write never reaches the rate limiter, never verifies, never retries. Rules: `Read` passes through. `Write` proceeds only when `--yes` and not `--dry-run`. `Destructive` proceeds only with `--yes`, regardless of any dry-run default (this preserves the README rule). Otherwise it returns `{ applied: false, reason, preview }`. `preview` comes from an optional `Previewable` capability on the adapter chain (`plan(op, args): PlannedRequest[]`, pure, no I/O), which is how the README promise "prints the exact request before `--yes`" survives. The guard calls `plan` through the router, so the preview reflects the adapter that would really execute.
- VerifyAfterDelete wraps only operations whose registry row has `verify`. After the inner call returns `applied: true`, it runs the named verifier, a read through the layers below (so it is retried and rate limited, and it is never short-circuited by a cache). Verifier: re-list, require the id absent (for devices, both endpoint id and applianceId), repeat once after a configurable delay (default 3 s, injected clock) because the research reports devices being restored shortly after deletion. Failure throws `VerificationFailedError` carrying the operation and what was still present. HTTP 200, `{"success":true}` or an empty body never count as evidence. Group writes (create, set members) use a membership comparison verifier for the same reason, so the registry `verify` field is not delete-specific even though the mandate names delete.
- Retry applies to `Read` only, bounded attempts, jittered backoff, honours 429, and never retries 401 or 403 or any `Write`. Duplicated writes on a real account are worse than a failed write.
- RateLimit is a single serial minimum-interval limiter (the existing 24-line logic) below the router, so the budget is shared across all adapters and also covers GraphQL, which the research shows also returns "too many requests". It sits below Retry so every retry attempt pays.
- The router is last so fallback is a transport decision under policy, not above it.

Conflict worth noting: Retry below Verify means a verify read that fails transiently is retried, but a verify that succeeds and finds the entity present is final and not retried. Correct, and it must be tested explicitly.

## 7. Error taxonomy

All extend `AlexaError`, which carries `code` (enum in `types.ts`), `cause`, and an `exitCode`. Mapped to process exit codes in one top-level handler in `bin/alexactl.ts`.

| Class | Raised when | Operator advice |
|---|---|---|
| `AuthExpiredError` | No stored session, or an explicit auth signal: 401, or refresh failure from alexa-cookie2, or a JSON body naming auth failure | Run `alexactl login`. |
| `EndpointRetiredError` | 403 or 404 with `text/html` body on a known API path, or a documented retirement signature | Not a session problem. Names endpoint and adapter. Router may fall back for reads. |
| `RateLimitedError` | 429 or GraphQL "Too many requests" | Wait; includes retry-after if given. |
| `ResponseShapeError` | zod parse of an Amazon response fails, or a 200 body carries `errors` or an "Input failed to validate" message, or a create returns no id | Amazon changed shape or rejected the body. Includes endpoint name and a truncated, redacted sample. |
| `VerificationFailedError` | A write returned success but read-back disagrees | Write may have been a no-op. Includes expected and observed. |
| `ConfigError` | zod config parse fails, unknown region, unreadable file | Message lists the offending keys. |
| `UsageError` | Bad arguments the CLI cannot express in commander (for example Echo-only operation on a smart home endpoint) | Print help hint. |

Classification lives in each adapter (it has status, headers and body), in one shared `classifyHttpFailure(status, contentType, path)` in `src/utils/errors.ts`. The old `/401|403|cookie|login|auth/i` message regex is deleted. An unclassifiable failure becomes plain `AlexaError` with `cause`, never `AuthExpiredError`. Dry-run is not an error and has no class.

## 8. Libraries

### 8.1 CLI parsing: commander 15, resolved against Jest ESM

commander 15 is ESM-only with `engines.node >=22.12`. The worry was that this would break Jest. Verified by spike in the scratch directory on the local Node 24.22: Jest 30.5.2 plus `@swc/jest` with `extensionsToTreatAsEsm: [".ts"]` and `NODE_OPTIONS=--experimental-vm-modules` loads commander and alexa-remote2 (CJS, default import) and passes. Without the flag it fails: Jest raises its "require(esm)" error even though Node 24 supports `require(esm)` natively, because Jest's own runtime does not take that path in this configuration; a CJS-transform variant without the flag also failed. Conclusion: the flag is required on Node 24. I could not test Node 26, so whether it is still required there is unknown (R3).

Alternatives considered: yargs 18 (types in a separate package, no gain), oclif (class per command, manifests, plugins: overkill), cac or citty (pre-1.0 or thinner, no strong reason to leave a working dependency), clipanion (only a 2024 release candidate). commander also stays testable: `buildProgram(deps)` in `src/cli/program.ts` with `exitOverride()` lets tests parse argv without spawning a process. `bin/alexactl.ts` stays a few lines.

### 8.2 Logging: pino 10 to stderr

Deciding property: the process holds a live session cookie, CSRF token and refresh token, so redaction must be by construction. pino `redact` paths cover `cookie`, `csrf`, `refreshToken`, `macDms`, `localCookie`, `headers.cookie`, `headers.authorization` and the `csrf` header. Output goes to fd 2 so stdout stays clean for `--json`. Default level `warn`; `-v` gives `info`, `-vv` gives `debug`. For TTYs use `pino-pretty` as an in-process stream (`pino(opts, pretty({ destination: 2, sync: true }))`), not a worker-thread transport, because worker transports interact badly with short-lived CLIs and Jest. In tests the logger is `pino({ level: "silent" })` or a capturing stream. `src/utils/logging.ts` exports `createLogger(opts)` and the `Logger` type is pino's own `Logger`; no extra wrapper interface, because pino's interface is already stable and a wrapper would be speculative. Rejected: consola (no first-class redaction, last release March 2025), winston (heavier, nothing needed). pino is CJS; default import works.

### 8.3 Config: cosmiconfig 10 plus zod 4

The researcher recommended a hand-rolled loader. The user mandate says established libraries for config, so that is overridden, but with open eyes: cosmiconfig's strengths (directory walking, many formats) are mostly unused here, and the hand-rolled loader was about 20 lines. What it still buys: explicit-path `load()`, JSON, YAML and JS support with a standard error type, and a recognizable approach. The file stays at `~/.config/alexactl/config.json` (or `$ALEXACTL_CONFIG_DIR/config.json`), so the documented path does not change. Rejected: conf (moves the path, wants to own writes), c12 (4.0.0 release candidate), convict (no bundled types, weak fit), dotenv (not a file-config tool).

Precedence unchanged and made explicit in `src/utils/config.ts`: built-in defaults, then region bundle (`REGIONS`, moved to `types.ts` as a const), then file, then environment (`ALEXACTL_*`), then CLI flags. One zod schema validates the merged object and `z.infer` produces the `Config` type. Unknown keys fail (typo protection). `minRequestIntervalMs` gets a floor so a typo cannot disable rate limiting. The default User-Agent postfix keeps the `Agent/alexactl` disclosure, passed as `apiUserAgentPostfix`; see risk R6.

### 8.4 Validation: zod 4

Two jobs: config, and the adapter boundary. Boundary schemas are tolerant (unknown keys allowed, minimal required fields) so that benign additions pass and structural drift becomes `ResponseShapeError` at the adapter instead of `undefined is not a function` in a command. Schemas live next to each adapter; only domain types are exported to `types.ts`. valibot rejected as no better fit for a Node CLI where bundle size is irrelevant.

### 8.5 Test runner: Jest 30 with @swc/jest

ts-jest versus @swc/jest. ts-jest's peer is `typescript >=4.3 <7`, which excludes the current npm `latest` (7.0.2), and its ESM path is fiddly. `@swc/jest` is a transpile-only transform, needs no TypeScript version compatibility, is fast, and was shown working in the spike. Cost: no type checking in tests, so `tsc --noEmit` over src including `__tests__` runs as a separate script (`npm run typecheck`) and as part of `npm test`. Jest config (the aggregate `jest` key in package.json):

```json
"jest": {
  "extensionsToTreatAsEsm": [".ts"],
  "transform": { "^.+\\.ts$": ["@swc/jest"] },
  "moduleNameMapper": { "^(\\.{1,2}/.*)\\.js$": "$1" },
  "testMatch": ["**/__tests__/**/*.test.ts"]
}
```

The `moduleNameMapper` exists because `module: nodenext` requires `.js` extensions on relative imports in `.ts` source, and Jest must resolve them back to `.ts`. `testMatch` is shown for explicitness; Jest's default already matches `__tests__` and `*.test.ts`, so it can be dropped. Script: `"test": "NODE_OPTIONS=--experimental-vm-modules jest"`; use `cross-env` only if Windows matters (it does not here). Tests import `test` and `expect` and `jest` from `@jest/globals` (needed under ESM, where `jest` is not a global) and use the `test("case", ...)` style. Fake timers drive the rate limiter, retry and delayed verification tests.

### 8.6 Lint and format

ESLint 10 and `typescript-eslint` 8.74 with `eslint.config.js` (flat config, the one unavoidable standalone file, since ESLint 10 no longer reads package.json config) using `js.configs.recommended` and `tseslint.configs.recommended`, no custom rules. Note: `recommended` does not include `no-floating-promises` (that is in the type-checked sets). Given the stakes on write paths, I recommend adding `tseslint.configs.recommendedTypeChecked`, but the mandate says recommended defaults, so the baseline stays and this is raised as an option (R7). Prettier: `"prettier"` key in package.json (`printWidth` 100, double quotes, trailing commas `all`). Scripts: `lint`, `format`, `format:check`.

## 9. Directory layout

Tests live in a `__tests__` directory inside each source directory, named `*.test.ts`.

```
bin/
  alexactl.ts                 thin: build program, run, map errors to exit codes
src/
  utils/
    types.ts                  constants, enums, interfaces, types: domain model, AlexaGateway and capability ports, WriteOutcome, OPERATIONS registry, REGIONS, ErrorCode, OpKind
    logging.ts                createLogger, redact paths
    config.ts                 schema (zod), loadConfig (cosmiconfig), precedence merge
    errors.ts                 AlexaError hierarchy and classifyHttpFailure (classes cannot live in types.ts, which holds no runtime logic)
    __tests__/
  gateway/
    createGateway.ts          composition root
    router.ts                 CapabilityRouter
    intercept.ts              typed Proxy helper
    adapters/
      remoteLib.ts            alexa-remote2 wrapper, only file importing it
      graphql.ts              raw GraphQL over HTTPS
      legacyRest.ts           phoenix and behaviors REST
      http.ts                 shared authenticated fetch (cookie, csrf, UA, Routines-Version)
      __tests__/
    decorators/
      dryRunGuard.ts  verifyAfterWrite.ts  retry.ts  rateLimit.ts  logging.ts
      __tests__/
    __tests__/
  session/
    sessionStore.ts           load/save over pass (execFile, no shell, stdin for secrets)
    pass.ts
    authProxy.ts              alexa-cookie2 login flow, local d.ts shim for alexa-cookie2
    __tests__/
  cli/
    program.ts                buildProgram(deps), commander wiring, global flags
    render.ts                 json and human renderers, tiny table
    commands/
      inventory.ts groups.ts routines.ts settings.ts login.ts
      __tests__/
    __tests__/
  types/
    alexa-cookie2.d.ts        declare module shim (the package ships no types)
```

`src/utils/` holds exactly the mandated three files plus `errors.ts`; the user mandate says utils "must hold" the three, which does not forbid a fourth, but if that is read strictly, `errors.ts` moves to `src/gateway/errors.ts` with no other change. Layering rule enforced by review (and optionally `no-restricted-imports`): `cli` imports `gateway` and `utils` only; `gateway/adapters` is the only code importing alexa-remote2; `utils/types.ts` imports nothing from the project.

## 10. TypeScript and ESM details

- `tsconfig.json` is a file and cannot live in package.json: it contains `"extends": "@tsconfig/node26/tsconfig.json"`, `strict`, `outDir: dist`, `rootDir: .`, `include: [bin, src]`, `exclude` for tests in the build config. This is a second unavoidable standalone file next to `eslint.config.js`. Use a `tsconfig.build.json` that excludes `__tests__` for emit.
- `@tsconfig/node26` sets `module: nodenext`, `target: es2025`, `esModuleInterop`, `skipLibCheck`, `types: ["node"]` (read from the 26.0.2 package). It does not set `strict`; add it.
- package.json: `"type": "module"`, `"bin": { "alexactl": "dist/bin/alexactl.js" }` (check the final emitted path against `rootDir`), `"engines": { "node": ">=24" }` (Jest 30 requires `>=24` on the 24 line; commander 15 requires `>=22.12`; local runtime is 24.22; set to 26 only when actually run on 26).
- alexa-remote2 interop: its `.d.ts` uses ambient `declare module "alexa-remote2"` with `export default class AlexaRemote`. Verified by spike under `tsc` 6.0.3 with `module: nodenext`: `import AlexaRemote from "alexa-remote2"; new AlexaRemote()` typechecks and at runtime `typeof AlexaRemote` is `function` in both Node ESM and Jest ESM. alexa-cookie2 ships no types and needs `declare module "alexa-cookie2"` (the spike reproduced TS7016).
- `.js` suffixes on relative imports in source, as nodenext requires.
- Do not use the `ESNext.Temporal` lib that the base config enables unless Node 26 is the real runtime; Temporal is not in Node 24.

## 11. Risks and open questions

| Id | Risk | Mitigation |
|---|---|---|
| R1 | npm `latest` TypeScript is 7.0.2. ts-jest peer is `<7` and typescript-eslint 8.74 peer is `<6.1`. Installing plain `typescript` breaks peers. | Pin `typescript@~6.0.3` (6.0.3 resolved in the spike). Re-evaluate when typescript-eslint widens its range. |
| R2 | Jest ESM requires `--experimental-vm-modules`, an experimental flag that prints a warning and may change. | Accepted: contained in the `test` script. Alternative if it worsens: Vitest, which would break the Jest mandate, so escalate to the user rather than switch silently. |
| R3 | Node 26 behaviour of Jest ESM, `@tsconfig/node26`, and `@types/node` was not tested; the local runtime is 24.22. | Run the spike on 26 in CI before setting `engines` to 26. Use `@types/node` matching the real runtime. |
| R4 | `@swc/jest` does no type checking and its handling of TS-only syntax (enums, `satisfies`, `import type`) can differ from tsc. | Typecheck gate in `npm test`; use `erasableSyntaxOnly`-friendly code where possible; `const` objects with `as const` instead of `const enum` for the registry. |
| R5 | The research claims for the new endpoints are largely single source: the GraphQL group and `forgetEndpoint` documents, the routine write shape (one author's live test), the User-Agent that Amazon currently requires (unknown), and whether `/api/phoenix/group` is alive (two sources disagree). None was run against Amazon. | Every non-library adapter method is flagged `experimental` in the registry; its `plan()` is always printed; verification is mandatory for it; fixture-based contract tests with sanitised recordings; a read-only `doctor` command probes each capability. First live use on a secondary account. |
| R6 | Amazon's August 2026 Agent Terms may apply. The README wording "behave like a single human" sits badly with the clause against concealing automation. The old config sets an `Agent/alexactl` string as `userAgent`, but per the research that option is the login-flow UA, while API requests send alexa-remote2's iPhone Alexa-app UA plus `apiUserAgentPostfix`, which the old code never sets. Legal applicability is unresolved. | Set `apiUserAgentPostfix` to `Agent/alexactl`; reword README; do not mimic human timing as a goal (rate limit for politeness, say so). Flag to the user as a decision for them, not for the code. |
| R7 | `recommended` ESLint does not catch floating or misused promises, which on a write path means a dropped `await` can apply or skip a destructive call silently. | Offer `recommendedTypeChecked` as an opt-in; otherwise rely on `tsc` and tests that assert call counts. Needs a user decision. |
| R8 | The Proxy-based interceptor is more opaque than classes and weakens stack traces. | Preserve method names via the registry; log operation name on every call; keep the helper under 40 lines with its own tests. |
| R9 | cosmiconfig is arguably more library than the fixed-path config needs, and its engines (`^22.18 || >=24`) are one more constraint. | Isolated behind `loadConfig`; replaceable by `JSON.parse` plus zod with no change to callers. Weakest decision in this ADR. |
| R10 | Verification delay (3 s default) adds latency to every destructive command and a still-present result after the delay is ambiguous (Amazon restoring a skill-linked device, or a slow backend). | Make delay configurable, report observed state in `VerificationFailedError`, document that skill-linked devices need unlinking at the source. |
| R11 | Phoenix retirement may spread to calls alexactl does use (`GET /api/phoenix/group`, `DELETE /api/phoenix/appliance/*`) with no notice. | Router fallback for reads; `EndpointRetiredError` distinct from auth; GraphQL adapter preferred for groups and device forget from the start. |
| R12 | The original JS has bugs unrelated to the rewrite (smart home inventory always empty from `getSmarthomeDevices` shape, `deleteSmarthomeDevice` called with an object, bogus reachability field). A straight port would carry them over. | Port by capability, not by file: new adapters are written against the research's confirmed shapes and tested with fixtures; do not translate `commands/inventory.js` line by line. |

## 12. Steelman against this design and calibration

The strongest objection: for a CLI of this size, a facade plus router plus five interceptors plus three adapters is architecture ahead of need, and the simplest thing that could work is one `AlexaClient` class with a retired-endpoint check. That would be right if the transport were stable. It is not: the research shows an endpoint family being retired on 2026-11-27, and two of the three transports do not exist yet. The over-engineering risk is real on two parts, which I would cut first if effort is tight: the router (start with a single adapter per capability and a config map, keep the interface) and the `Previewable` plan mechanism (start by printing op and args, add request previews for the experimental adapters only).

Confidence: high that the facade, the interceptor ordering and the error taxonomy are right for this problem; high on the Jest ESM, swc and TypeScript pin findings for Node 24 (tested); medium on cosmiconfig as the config library and on Proxy interceptors versus explicit classes (taste with a real cost); low on every Amazon endpoint detail, which is inherited from the research and unverified live. What would change my mind: Node 26 Jest working without the VM flag (drop it); typescript-eslint supporting TS 7 (unpin); a stable official Alexa API (collapse adapters); a daemon or watch mode (revisit circuit breaker and caching).
