# Development

## Setup

Node 22.18 or newer (`engines.node` is `>=22.18`, and `doctor` checks the same minimum). CI runs Node 22 and 24. Node 26 has not been tested. `@types/node` is on the 22 line, so code must not rely on newer runtime APIs. `package.json` has `"type": "module"`, so the project is ESM end to end.

```
npm install
npm run build
npm test
```

The entry point is `src/index.ts`, which compiles to `dist/index.js` (the `bin` target in package.json). Its shebang is preserved by `tsc`, and the `postbuild` script marks the file executable with a node one-liner, so it works on any OS. Build before running the CLI (`node dist/index.js --version`) and after every source change. `dist/` and `node_modules/` are gitignored.

## Scripts

| Script | What it runs |
|---|---|
| `npm run build` | builds the library workspace (`npm run build -w @andremmfaria/alexa-client`), then `tsc -p tsconfig.build.json`, emits `dist/`; `postbuild` then runs chmod 755 on `dist/index.js` (planned form, final after plan T1.1) |
| `npm run typecheck` | builds the library declarations, then `tsc --noEmit` over `src` and `tests`, unit tests included (planned form, final after plan T1.1) |
| `npm run gen:check` | regenerates the library's spec derived artefacts and fails on any diff (runs on one ubuntu Node 24 cell in CI; see [Generated files check](#generated-files-check)) |
| `npm run test:live:write` | approval gated live write scripts under `tests/live-write` (not Jest, never in CI, plan D12; planned) |
| `npm run lint` | `eslint .` |
| `npm run format` | `prettier --write .` |
| `npm run format:check` | `prettier --check .` |
| `npm test` | `node --experimental-vm-modules node_modules/jest/bin/jest.js`, the unit tests under `src` only |
| `npm run test:e2e` | the same jest command with `--testMatch "**/tests/e2e/**/*.test.ts"` and a 120 s test timeout; spawns the BUILT CLI, so run `npm run build` first |
| `npm run test:live` | the same restricted to `tests/live` with a 180 s timeout; skipped unless `ALEXACTL_LIVE=1`, never run in CI |
| `npm run prepublishOnly` | `typecheck`, `lint`, `test` and `build` in a row (it does not run `format:check` or `test:e2e`) |

`npm test` does not run the typecheck. Tests are transpiled by `@swc/jest`, which strips types without checking them, so run `npm run typecheck` as a separate gate. A passing test run proves nothing about type errors.

## Generated files check

`npm run gen:check` builds the tools with `tsc` and then runs each generator in its `--check` mode, which regenerates in memory or in a temp directory and compares with the committed files without writing anything. It runs every check even after a failure, names each stale file and exits 1 if any differ. It works on a clean checkout after `npm ci` and takes about six seconds. CI runs it on the ubuntu Node 24 cell only.

The checks are `spec:extract` (`lib/alexa-client/spec/extracted/*.json`, the gitignored `.local` files are not compared), `spec:extract-identity` (`profiles.yaml` and the hosts in `spec.json`), `spec:gen-rest` (`catalog.generated.tsp` and `openapi/openapi.yaml`) and `spec:infer-sdl` (`schema.reconstructed.graphql` and `inferred-types.json`). The seeded GraphQL documents under `spec/graphql/operations` are hand maintained after seeding and are not regenerated or compared.

To fix a reported file, run the matching `npm run spec:<name>` command without `--check` and commit the result. Never hand edit a generated file. To add a generator, give it a `--check` mode that exits 1 on drift and append one line to the `CHECKS` list in `tools/gen-check/cli.ts`.

## Toolchain notes

- TypeScript is pinned to `~6.0.3`. The installed typescript-eslint declares the peer range `>=4.8.4 <6.1.0`, so a newer TypeScript needs a typescript-eslint release that widens it. Revisit then.
- `tsconfig.json` extends `@tsconfig/node26` (which supplies `module: nodenext`, `target: es2025` and `types: ["node"]`), sets `strict`, `noEmit`, `sourceMap`, `noFallthroughCasesInSwitch`, `forceConsistentCasingInFileNames`, and overrides `lib` to `["es2025", "ESNext.Collection"]`, which leaves out the base's `ESNext.Temporal`. It has no `rootDir`. Because `module` is `nodenext`, relative imports in source carry a `.js` suffix even though the file is `.ts`. Do not use Temporal; the runtime is Node 22.
- `tsconfig.build.json` is the emit config: it extends `tsconfig.json`, turns `noEmit` off, sets `rootDir: src`, includes only `src`, and excludes `src/**/__tests__`, `src/**/__fixtures__` and `src/testing`. Nothing under `tests/` is built. The base `tsconfig.json` includes both `src` and `tests`, so typecheck and lint cover them.
- Prettier config is under the `prettier` key in package.json (print width 100, double quotes, trailing commas, semicolons). `.prettierignore` skips `dist`, `node_modules`, `package-lock.json`, `docs` and `build`, so `format:check` does not cover these docs; generated library output is formatted at generation time and ignored by the check. A `lint-staged` key is in package.json (prettier, and `eslint --fix` for `.ts`), but no hook runner (husky or similar) and no `lint-staged` dependency is installed, so nothing runs it automatically.
- ESLint 10 flat config in `eslint.config.js` uses `@eslint/js` recommended and `typescript-eslint` recommended, ignores `**/dist/**`, `build`, `node_modules`, `docs` and `lib/alexa-client/src/generated/**`, and declares Node globals for the plain `tests/**/*.mjs` scripts (the network preload and the session seeder). The type-checked rule sets are not on, so it does not catch floating promises. A dropped `await` on a write path is caught only by tests that assert call counts and by review.
- `lib/alexa-client` is an npm workspace with its own tsconfigs and a `tsconfig.tools.json` for the generator tools (run by Node, `.ts` specifiers, erasable syntax only); Jest maps `@andremmfaria/alexa-client` and `@andremmfaria/alexa-client/spec` to the library source. It is its own package: CI builds it and publishes it to the repository's GitHub Packages npm registry, while alexactl consumes it by subpath import and the packaging stages a copy (plan T1.5).
- Enums are `as const` objects with a derived type (for example `OpKind`, `ErrorCode`), because `@swc/jest` and plain type-stripping handle them without a transform step.

## Upgrading alexa-remote2 and alexa-cookie2

Both packages are pinned to exact versions in `package.json` (no range operator), because Amazon-facing behavior can change in a patch release and a surprise bump must not arrive through `npm install`. To upgrade, bump one package at a time with `npm install --save-exact <name>@<version>`, check that `package-lock.json` changed only for that package, run the gates (`npm ci`, `typecheck`, `lint`, `format:check`, `test`, `test:e2e`, `build`) and the recorded fixture tests, and then do a live read-only check on vermelho against the real account (for example `alexactl doctor --online` and an inventory read) before merging.

## Jest and ESM

Jest runs in ESM mode: `extensionsToTreatAsEsm: [".ts"]`, the `@swc/jest` transform, and `node --experimental-vm-modules` in the `test` script. Without the flag Jest fails to load ESM-only dependencies such as commander 15. The flag prints an `ExperimentalWarning` on every run; that is expected. Calling `jest` directly without the flag will fail, so use `npm test` or the same node command.

`moduleNameMapper` maps `^(\.{1,2}/.*)\.js$` to `$1`, so the `.js` suffixes in source resolve back to `.ts` files. `testMatch` is `**/__tests__/**/*.test.ts` and `testPathIgnorePatterns` skips `/node_modules/` and `/dist/`. The jest config lives under the `jest` key in package.json.

Under ESM, `jest` is not a global. Import what you use from `@jest/globals`. Avoid `jest.unstable_mockModule`. The code is built for injection by parameter instead, so tests pass fakes in and need no module mocking.

## Test layout and style

Each source directory has its own `__tests__/` folder with `<name>.test.ts` files next to the code they cover. Tests use the flat `test("case", ...)` style, not `describe` nesting:

```ts
import { expect, test } from "@jest/globals";

test("a delete without --confirm is skipped", async () => {
  // arrange with createFakeGateway(), act, assert on calls and output
});
```

Helpers:

- `src/testing/fakeGateway.ts`: `createFakeGateway(overrides)` records every call in `.calls`.
- `src/testing/statefulRemote.ts`: an in-memory alexa-remote2 stand-in with `applies`, `noop` and `graphql-error` modes, used by `gateway/__tests__/writePaths.test.ts` to drive the real decorator stack and real adapters offline.
- `src/cli/__tests__/program.test.ts` builds the whole program with injected deps and a fake gateway, and keeps `EXPERIMENTAL_COMMANDS`, the help text and `OPERATIONS[*].experimental` in step.

Tests never touch the network, a real Alexa account, or `pass`. Fake timers or an injected `sleep` drive the rate limiter, retry and delayed verification.

## Cross-platform code and tests

The suite runs on Linux, macOS and Windows (see the matrix below), so code and tests must not assume POSIX.

- Write files that hold private data through `src/utils/privateFs.ts`: `ensurePrivateDir` (0700), `writePrivateFile` (0600, `exclusive: true` refuses an existing file) and `appendPrivateLine`. The mode arguments are no-ops on Windows. `writeFileAtomic` in `src/utils/atomicFs.ts` writes through a unique temp file and rename, retries the rename on Windows, and takes injectable `fs`, `sleep` and `platform` so tests never wait real time.
- Build paths with `resolvePaths` in `src/utils/paths.ts`, not by joining `~/.config` by hand. It takes `platform`, `env` and `home` as inputs and uses `path.win32` or `path.posix`, so a Linux host can test the Windows layout.
- Assert file modes with `expectPrivateMode(path, "file" | "dir")` from `src/testing/fsAssert.ts` (excluded from the build). On POSIX it checks 0600 or 0700 exactly. On Windows it checks only that the path exists, is the right kind and is not a symlink. Do not write raw `mode & 0o777` assertions.
- Gate a test that needs a real POSIX behaviour with the idiom `const posixOnly = process.platform === "win32" ? test.skip : test;`, and say why in a comment. Prefer an injected `platform` over gating, so the Windows branch is covered everywhere.
- Do not hard code `/` in expectations on paths, and compare temp paths with care: Windows runners may report short names (`RUNNER~1`). Remove temp dirs with `{ recursive: true, force: true, maxRetries: 3 }`.
- Keyring tests must never load the real native module by default. Inject the module with the `load` option of `keyringProvider` (`load: async () => fake`), and assert on the options the fake received. The one test that uses the real `@napi-rs/keyring` is gated: `const realKeyring = process.env["ALEXACTL_TEST_KEYRING"] ? test : test.skip;`. Set `ALEXACTL_TEST_KEYRING=1` only where an unlocked OS keyring exists. `ci.yml` does not set it on any cell today, so that test is skipped in CI.
- Any test that handles a key or a session uses sentinel values and asserts that they never appear in a thrown message, a report or stderr.

## End to end and live tests

The top level `tests/` directory holds two kinds of tests that are not unit tests. It is the one exception to the `__tests__` convention: these directories are already test directories, so files are plain `*.test.ts` and the tree mirrors `src/` (for example `tests/e2e/cli/commands/doctor.test.ts`). They keep the flat `test(...)` style. `npm test` stays unit only (its `testMatch` needs a `__tests__` directory), and each kind has its own script, which passes a `--testMatch` for its directory to the same jest config.

- `tests/e2e` (`npm run test:e2e`) runs on every CI cell. Each test spawns the built CLI (`node dist/index.js ...`) with an argv array and no shell, in a fresh temp sandbox: `ALEXACTL_CONFIG_DIR` points into it, `ALEXACTL_SECRET_BACKEND=file`, and `ALEXACTL_SESSION_KEY_FILE` points at a key made by `session keygen --out`. A fake session is stored through the built `FileSecretStore` by `tests/support/seedSession.mjs`, so no login happens. `NODE_OPTIONS=--import=tests/support/networkMock.mjs` replaces `node:https` and `node:http` with an in-process Amazon mock that serves the JSON in `tests/support/fixtures` and records every request to a log the test reads back. The preload also blocks raw sockets, TLS, DNS and HTTP/2, and any request to a host it does not know kills the process with exit code 97. The helpers in `tests/support/sandbox.ts` assert after each run that no request was blocked or unmocked, that a read only command sent no write (GraphQL reads are POSTs, so the check looks at the query), and that no fake cookie, csrf, token or key reached stdout or stderr. The sandbox also points `ALEXACTL_SYSTEM_CONFIG` at a missing file and sets `ALEXACTL_MIN_REQUEST_INTERVAL_MS=100`, and `tests/support/readSession.mjs` decrypts `session.enc` so a test can check what a refresh stored. The mock serves two fixture sets from `tests/support/fixtures`: hand-written scenario files (UNVERIFIED, see [todo.md](../../todo.md)) and, when a test passes `ALEXACTL_E2E_FIXTURES=recorded`, the redacted real-account recordings in `tests/support/fixtures/recorded`.
- `tests/live` (`npm run test:live`) is opt in and never runs in CI. It calls the built CLI against a real Amazon account with your real config and session, and only for read only commands (`doctor`, with or without `--online`, `login check`, `inventory`, `groups list`, `routines list`). `tests/support/live.ts` refuses any other command, any `--yes`, `--confirm` or `--dry-run`, and any `export` or `import`. Everything is skipped, and reported as skipped, unless `ALEXACTL_LIVE=1` is set and `login check` finds a stored session. Like any read, `doctor --online` may let alexa-remote2 refresh the cookie, which is written back to the session store.
- `tests/live/alexa-client/` holds the library read harness: it sends one named query document, refuses any document that does not parse as a query and any non GET REST request, honours `live-halt`, writes raw answers to a private scratch directory and prints classes and counts only. It is a different mechanism from `tests/support/live.ts`, whose allow list is not extended. `tests/live-write/` holds the approval gated write runner (`npm run test:live:write`).

### CI matrix

`ci.yml` runs the gates on `ubuntu-latest`, `macos-latest` and `windows-latest` with Node 22 and 24, six cells, named `Gates (<os>, Node <version>)`. Typecheck, lint and format check run on ubuntu only, tests, build, the `node dist/index.js --version` smoke test, `npm run test:e2e` and the packed tarball smoke test run on all six. No cell is `continue-on-error`, so all six block, and `release.yml` reuses the same workflow so the matrix also gates the tag and the publish on `main`. Four more job groups need the gates and also block: `Package (<arch>)` (deb and rpm on amd64 and arm64, with container smoke tests), `Bundle (<target>)` and `Smoke (<target>)` (unsigned Windows and macOS archives and installers, four targets) and `Homebrew formula`. See [releasing.md](../ops/releasing.md). One ubuntu Node 24 step runs `npm run gen:check`. The structural identifier scanner runs on every cell.

## Build the .deb and .rpm locally

`packaging/build.sh [amd64|arm64]` builds both packages into `build/out/` (gitignored). Run `npm run build` first, on Linux, on the architecture you package for, because the production `node_modules` contain native modules (`@napi-rs/keyring`). The script downloads nfpm 2.49.0 into `build/tools/` and checks it against a pinned sha256, stages `package.json`, `package-lock.json` and `dist` with `npm ci --omit=dev --ignore-scripts` in `build/pkg/`, then runs `nfpm` on `packaging/nfpm.yaml` for each format. Once the client library lands, `build.sh` also stages `lib/alexa-client` as a copy in `build/pkg/` (or uses the subpath import fallback), as decided by plan task T1.5. `packaging/smoke.sh <package> <version>` installs a package inside a container and checks `--version` and an offline `doctor`, for example `docker run --rm -v "$PWD/build/out:/p:ro" -v "$PWD/packaging/smoke.sh:/smoke.sh:ro" node:22-bookworm sh /smoke.sh /p/alexactl_0.3.0_amd64.deb 0.3.0` (use the version in package.json).

## Conventions

- One composition root: `createGateway`. Commands receive a gateway and a renderer and return data. They never import alexa-remote2.
- Adapters are the only place Amazon vocabulary, URLs and quirks live. Domain code is pure.
- Writes return `WriteOutcome`. Do not throw for a dry run.
- Never retry a write, never add a fallback to a second destructive path, and never treat a 200 as success.
- Parse every Amazon response with a tolerant zod schema at the adapter boundary and throw `ResponseShapeError` on drift.
- Log operation names and outcomes only. Never log arguments, cookies, tokens or response bodies.
- Anything printed to stdout must be the command result. Notices, warnings and snapshot paths go to stderr so `--json` stays parseable.
- Comments say why, not what. Experimental and unverified code says so in a comment at the definition.

## Add a gateway operation

1. Add the method to the right capability interface in `src/utils/types.ts` (`DeviceCapability`, `SmartHomeCapability`, `RoutineCapability` or `NotificationCapability`).
2. Add its row to `OPERATIONS`: `kind`, and `verify`, `snapshot` or `experimental` where they apply. The `satisfies Record<keyof AlexaGateway, ...>` check makes the compiler fail until you do.
3. If it needs a verifier, add a `VerifyKind` value and its entry in `VERIFIERS` in `decorators/verifyAfterWrite.ts` (the record is keyed by `VerifyKind`, so a missing verifier fails the typecheck).
4. If it is destructive or flagged `snapshot`, add a collector in `COLLECTORS` in `decorators/snapshot.ts`. Without one the operation refuses to run.
5. If it should appear in the audit log with extra fields, extend `describe` in `decorators/audit.ts`.
6. Implement it in an adapter (below). If the operation is a write, add a case to `RemoteLibAdapter.plan` so a dry run can print the request.
7. If it is experimental, add its command path to `EXPERIMENTAL_COMMANDS` and keep the help text consistent. A test checks the three agree.
8. Add the command in `src/cli/commands/*.ts` and register it in `src/cli/program.ts` with `gatewayAction`. Use `addWriteFlags` for writes and `addDeleteFlags` for deletes. Resolve and validate targets in the command layer before the gateway call.
9. Write tests: the command with a fake gateway, the adapter with a fake transport or remote, and the guard behavior (skipped without `--yes`, nothing sent). Add it to the write path test if it is a write.
10. Update usage.md, and architecture.md if a classification table changed.

## Add an adapter

An adapter for one endpoint family depends on the `Transport` port, not on alexa-remote2.

1. Create `src/gateway/adapters/<name>.ts` with a class that takes a `Transport` (and any read callbacks it needs, like `GraphqlAdapter` takes `readGroups`). Validate arguments, build requests, send them through `transport.request`, and parse the answer with a wire function. Add a pure `plan(op, args): PlannedRequest[]` that describes the requests without sending them.
2. Put the request constants, schemas and mappers in `src/gateway/wire/<name>.ts`, with fixtures in `wire/__fixtures__/` (hand-written ones marked UNVERIFIED, see the fixtures policy below).
3. Construct it in the `RemoteLibAdapter` constructor, delegate the gateway methods to it, and route its operations in `plan`.
4. Test it offline with a fake `Transport` that returns fixtures. Assert the request (method, path, headers, body, real arrays) as well as the parse. Include negative fixtures: HTTP 200 with an errors list, an HTML body, an empty success that did nothing.
5. Do not add a fallback to another endpoint for a write.

To add a second implementation of an existing capability (for example a GraphQL adapter for device state when alexa-remote2 stops working), implement the same port, and compose it in `createGateway` or the `RemoteLibAdapter` constructor behind the same decorators. Commands do not change. An adapter for a library family calls generated operations through `src/gateway/client` and keeps only the domain mapper by hand.

## Doctor and fixtures policy

`alexactl doctor --online` is the drift canary. It runs the read probes through the same gateway and validates real responses against the zod wire schemas. A `drift` result means Amazon changed a shape.

Two kinds of fixture exist. `echoDevices.ts`, `groups.ts`, `mutations.ts`, `routineDetail.ts` and `routines.ts` in `src/gateway/wire/__fixtures__/` are hand-written from other projects' documented shapes and carry an `UNVERIFIED` comment, as do the scenario files directly in `tests/support/fixtures/`. They prove that the code handles a shape, not that Amazon sends it. `recorded.ts` (and `endpoints.ts`, built on it) reads the redacted recordings of read responses in `tests/support/fixtures/recorded/` (one amazon.co.uk account, recorded 2026-11-30: 11 of 96 endpoints, 7 groups, 12 routines, 17 Echo devices), which the e2e mock also serves. Those are real shapes from one account, not a guarantee for other accounts. Rules:

- A hand-written fixture stays marked UNVERIFIED until it is replaced by a recording from a live account.
- Recordings must be redacted before they are committed: cookies, CSRF and refresh tokens, serial numbers, account ids, home names, spoken text and real device names replaced by stable placeholders. applianceIds keep their prefix and special characters (`SKILL_`, `AAA_`, `#`, `=`, `+`) because those are the point.
- Write endpoint fixtures cannot be recorded without mutating an account. They stay hand-written and UNVERIFIED until a live test on a secondary account has run and the real answers are recorded.
- `doctor --record` was proposed in a decision record but is not built. Recording is manual today.
- Library fixtures live in `lib/alexa-client/fixtures/recorded`, redacted by `tools/redact` with deterministic placeholders. Two scans guard them: a structural scan in the repository that runs in CI (endpoint ids that are not placeholders, serial, MAC, email and token shapes, home paths) and a private denylist kept in the config directory. A `VERIFIED-live` label needs the fixture id and hash, the hash of the sent document (`documentHash`), the run date and the profile id, and drops to `INFERRED` when the document text changes.
- Keep the `UNVERIFIED` wording in code comments, README and these docs until the matching todo item is done. A green suite is not evidence about Amazon.
