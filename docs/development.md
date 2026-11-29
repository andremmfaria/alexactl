# Development

## Setup

Node 22.18 or newer. Devel currently runs 22.22.1. Node 26 has not been tested. `package.json` has `"type": "module"`, so the project is ESM end to end.

```
npm install
npm run build
npm test
```

The entry point is `src/index.ts`, which compiles to `dist/index.js` (the `bin` target in package.json). Its shebang is preserved by `tsc`, and the `postbuild` script marks the file executable with a node one-liner, so it works on any OS. Build before running the CLI (`node dist/index.js --version`) and after every source change. `dist/` and `node_modules/` are gitignored.

## Scripts

| Script | What it runs |
|---|---|
| `npm run build` | `tsc -p tsconfig.build.json`, emits `dist/`; `postbuild` then runs chmod 755 on `dist/index.js` |
| `npm run typecheck` | `tsc --noEmit` over `src` including tests |
| `npm run lint` | `eslint .` |
| `npm run format` | `prettier --write .` |
| `npm run format:check` | `prettier --check .` |
| `npm test` | `node --experimental-vm-modules node_modules/jest/bin/jest.js` |

`npm test` does not run the typecheck. Tests are transpiled by `@swc/jest`, which strips types without checking them, so run `npm run typecheck` as a separate gate. A passing test run proves nothing about type errors.

## Toolchain notes

- TypeScript is pinned to `~6.0.3`. npm's `latest` was 7.x, which typescript-eslint and ts-jest peer ranges did not cover when this was set up. Revisit when typescript-eslint widens its range.
- `tsconfig.json` extends `@tsconfig/node26`, sets `strict`, `noEmit`, `rootDir: src`, and `lib: ["es2025", "ESNext.Collection"]`. `module` is `nodenext`, so relative imports in source carry a `.js` suffix even though the file is `.ts`. Do not use Temporal; the runtime is Node 22.
- `tsconfig.build.json` is the emit config and leaves out tests.
- Prettier config is under the `prettier` key in package.json (print width 100, double quotes, trailing commas, semicolons). `lint-staged` runs prettier and `eslint --fix`.
- ESLint 10 flat config in `eslint.config.js` uses `@eslint/js` recommended and `typescript-eslint` recommended, ignores `dist`, `node_modules` and `docs`. The type-checked rule sets are not on, so it does not catch floating promises. A dropped `await` on a write path is caught only by tests that assert call counts and by review.
- Enums are `as const` objects with a derived type (for example `OpKind`, `ErrorCode`), because `@swc/jest` and plain type-stripping handle them without a transform step.

## Jest and ESM

Jest runs in ESM mode: `extensionsToTreatAsEsm: [".ts"]`, the `@swc/jest` transform, and `node --experimental-vm-modules` in the `test` script. Without the flag Jest fails to load ESM-only dependencies such as commander 15. The flag prints an `ExperimentalWarning` on every run; that is expected. Calling `jest` directly without the flag will fail, so use `npm test` or the same node command.

`moduleNameMapper` maps `^(\.{1,2}/.*)\.js$` to `$1`, so the `.js` suffixes in source resolve back to `.ts` files. `testMatch` is `**/__tests__/**/*.test.ts`.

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
2. Put the request constants, schemas and mappers in `src/gateway/wire/<name>.ts`, with hand-written fixtures in `wire/__fixtures__/`.
3. Construct it in the `RemoteLibAdapter` constructor, delegate the gateway methods to it, and route its operations in `plan`.
4. Test it offline with a fake `Transport` that returns fixtures. Assert the request (method, path, headers, body, real arrays) as well as the parse. Include negative fixtures: HTTP 200 with an errors list, an HTML body, an empty success that did nothing.
5. Do not add a fallback to another endpoint for a write.

To add a second implementation of an existing capability (for example a GraphQL adapter for device state when alexa-remote2 stops working), implement the same port, and compose it in `createGateway` or the `RemoteLibAdapter` constructor behind the same decorators. Commands do not change.

## Doctor and fixtures policy

`alexactl doctor --online` is the drift canary. It runs the read probes through the same gateway and validates real responses against the zod wire schemas. A `drift` result means Amazon changed a shape.

Every fixture in `src/gateway/wire/__fixtures__/` is hand-written from other projects' documented shapes and carries an `UNVERIFIED` comment. They prove that the code handles a shape, not that Amazon sends it. Rules:

- A fixture stays marked UNVERIFIED until it is replaced by a recording from a live account.
- Recordings must be redacted before they are committed: cookies, CSRF and refresh tokens, serial numbers, account ids, home names, spoken text and real device names replaced by stable placeholders. applianceIds keep their prefix and special characters (`SKILL_`, `AAA_`, `#`, `=`, `+`) because those are the point.
- Write endpoint fixtures cannot be recorded without mutating an account. They stay hand-written and UNVERIFIED until a live test on a secondary account has run and the real answers are recorded.
- `doctor --record` was proposed in a decision record but is not built. Recording is manual today.
- Keep the `UNVERIFIED` wording in code comments, README and these docs until the matching todo item is done. A green suite is not evidence about Amazon.
