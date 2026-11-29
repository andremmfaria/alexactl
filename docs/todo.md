# Todo

State as of commit 9745cc2 on branch `ts-rewrite`, plus the documentation commit that adds this file. 263 tests in 32 suites pass offline on devel (Node 22.22.1). Nothing has run against a live Amazon account.

## Done

- [x] Research: Alexa endpoint fixes, patterns and libraries (`docs/research/`). Single-source claims, none verified live.
- [x] ADR 0001 and three fix reviews (safety, correctness, maintainability) in `docs/decisions/`.
- [x] Original JavaScript tool, the starting point: fc6e6f2.
- [x] TypeScript port: gateway facade, capability ports, decorators, adapters, zod config, pino logging, Jest ESM: 4ae4f68.
- [x] Step B, reads, classification and safety foundations:
  - 3affe31: classify HTTP failures by status, content type and body, 403 is ambiguous.
  - f48817a: inventory via `getSmarthomeDevicesV2` with zod wire schemas, groups read via GraphQL with phoenix read fallback.
  - 8300efe: consistent agent self-identification, README risks rewrite.
  - 3cba786: pure stale detection and `inventory stale`.
  - 55c2cad: `--yes` is the only consent, dry run leaves the session alone, session save failures surface, region recorded, versioned routines export.
  - a54e5ca: pre-delete snapshot.
  - c9f88dd: `doctor` with offline checks and opt-in `--online` read-only probes.
- [x] Step C, experimental writes and their safety net:
  - bb8c9a2: smart home device delete via GraphQL `forgetEndpoint` with the endpoint id.
  - 2f818dc: groups via GraphQL with safe member changes and membership verification.
  - 51290b1: routine writes through the non-v2 behaviors API with the alexactl export format.
  - e38de62: `--confirm <id>` for deletes, audit log, experimental flagging.
  - 9745cc2: end-to-end offline write path tests and docs.
- [x] Step D: documentation in `docs/` and this list (the commit that adds this file).
- [x] Entry point: `src/index.ts` compiles to `dist/index.js` (the `bin` target), shebang kept by `tsc`, executable bit set by the `postbuild` script. `bin/alexactl.js` is gone.
- [x] Packaging: name `@andremmfaria/alexactl`, version 0.1.0 (package.json and `VERSION` agree), `files` allowlist, `publishConfig` for GitHub Packages, repository, homepage and bugs fields, and `prepublishOnly` running typecheck, lint, test and build. `npm pack --dry-run` checked. Not published.
- [x] CI and release workflows written (`.github/workflows/ci.yml`, `release.yml`): all gates on Node 22 and 24, a tag per branch that follows the version in package.json and never moves, and publish plus a GitHub Release on `main` only. See releasing.md. They have not run on GitHub yet.
- [x] Documentation: worked examples in usage.md, README install and quick start, releasing.md.

## Remaining, in order

- [ ] First live login on a secondary account: nothing past the offline suite is proven until a real session exists, and this also tests the `Agent/alexactl` login User-Agent.
- [ ] Run `alexactl doctor --online` and record the responses as fixtures, replacing every UNVERIFIED hand-written one: green tests currently say nothing about what Amazon sends.
- [ ] Live test in the safe order from the safety review (docs/safety.md): read-only calls, then rename, then group create, update and delete on a throwaway, then `forgetEndpoint` on a throwaway device, routines last: each step needs the previous one clean, and the experimental commands cannot lose their label until they pass.
- [ ] Verify the `Routines-Version` header (`3.0.264101`) and the sensitive keyword list against real routines: a stale header is the first suspect for "Input failed to validate", and the keyword scan may miss or over-match real actions.
- [ ] Resolve the reachability source (a separate optional GraphQL query) and room data: reachability is `unknown` and room is empty for every smart home device, which weakens stale detection and the inventory view.
- [ ] Harden the login proxy: bind to the chosen address instead of `0.0.0.0`, add a timeout (about 10 minutes), warn that the flow is HTTP on the LAN, and refuse to start if the port is taken: the password and OTP cross the LAN in cleartext today with no timeout.
- [ ] Extend the log redactor: add `refresh_token`, `access_token`, `Set-Cookie`, `Atna|` and `Atnr|` patterns, and pass top-level error output through it: the current key list is narrower than the safety review asked for.
- [ ] Add a refresh-token paste login fallback: gives a way in when the proxy flow is blocked, without the tool ever handling a password.
- [ ] Triage `npm audit` (21 moderate and low vulnerabilities reported): find out which are reachable from a CLI that talks to one host and which are dev-only.
- [ ] Test on Node 26 (devel runs 22.22.1): `@tsconfig/node26` is the base config and Jest ESM behavior, `--experimental-vm-modules` and `engines` are untested there.
- [ ] Watch alexa-remote2 upgrades (issue 319, the phoenix 403 and the GraphQL migration), pin `alexa-remote2` and `alexa-cookie2` to exact versions, and prepare a drop-in GraphQL adapter for device state: the library is the one dependency Amazon can break without notice.
- [ ] Decide on pushing to GitHub, private first: nothing is pushed yet and the repo has no remote policy. Pushing also starts the release workflow, which tags every branch push.
- [ ] Run the new workflows on GitHub for the first time and fix what they turn up: `ci.yml` and `release.yml` were syntax checked and shellchecked offline only, and the pinned action majors (`checkout@v5`, `setup-node@v5`) were not checked against current releases. Also confirm the default branch is `main` and that Actions may write contents and packages.
- [ ] Add native Windows and macOS support, following [plans/cross-platform.md](plans/cross-platform.md) (phases 0 to 5: CI matrix, portable file layer, paths, secret stores, login proxy, docs). The first step is to create the feature branch `cross-platform`. Research is in [research/cross-platform.md](research/cross-platform.md).
- [ ] Decide cosmiconfig versus a hand-rolled loader: only an explicit path is loaded, so the library mostly adds weight (ADR risk R9 calls it the weakest decision).
- [ ] Consider `recommendedTypeChecked` ESLint: the default set misses floating and misused promises, and a dropped `await` on a write path can silently skip or apply a call.
