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
- [x] The deb and rpm depend on `pass`, ship `/etc/alexactl/config.json` (`secretBackend: pass`) and `doctor` lists the config files loaded; a system config layer exists below the user file.

## Remaining, in order

- [ ] Manual check: install the deb on a real host, run `gpg` and `pass init`, `alexactl login`, then `doctor` (the CI smoke test only proves the pass backend is selected, with an uninitialised store). The rpm is only smoke tested on Fedora in a container.
- [ ] First live login on a secondary account: nothing past the offline suite is proven until a real session exists, and this also tests the `Agent/alexactl` login User-Agent.
- [ ] Run `alexactl doctor --online` and record the responses as fixtures, replacing every UNVERIFIED hand-written one: green tests currently say nothing about what Amazon sends.
- [ ] Live test in the safe order from the safety review (docs/safety.md): read-only calls, then rename, then group create, update and delete on a throwaway, then `forgetEndpoint` on a throwaway device, routines last: each step needs the previous one clean, and the experimental commands cannot lose their label until they pass.
- [ ] Verify the `Routines-Version` header (`3.0.264101`) and the sensitive keyword list against real routines: a stale header is the first suspect for "Input failed to validate", and the keyword scan may miss or over-match real actions.
- [ ] Resolve the reachability source (a separate optional GraphQL query) and room data: reachability is `unknown` and room is empty for every smart home device, which weakens stale detection and the inventory view.
- [x] Login proxy bind: it now binds `127.0.0.1` by default, `--lan` binds the one printed address and warns about cleartext HTTP, and a taken port is a hard failure with a message. Still open: a timeout (about 10 minutes), since the proxy waits forever.
- [ ] Extend the log redactor: add `refresh_token`, `access_token`, `Set-Cookie`, `Atna|` and `Atnr|` patterns, and pass top-level error output through it: the current key list is narrower than the safety review asked for.
- [ ] Add a refresh-token paste login fallback: gives a way in when the proxy flow is blocked, without the tool ever handling a password.
- [ ] Triage `npm audit` (21 moderate and low vulnerabilities reported): find out which are reachable from a CLI that talks to one host and which are dev-only.
- [ ] Test on Node 26 (devel runs 22.22.1): `@tsconfig/node26` is the base config and Jest ESM behavior, `--experimental-vm-modules` and `engines` are untested there.
- [ ] Watch alexa-remote2 upgrades (issue 319, the phoenix 403 and the GraphQL migration), pin `alexa-remote2` and `alexa-cookie2` to exact versions, and prepare a drop-in GraphQL adapter for device state: the library is the one dependency Amazon can break without notice.
- [ ] Decide on pushing to GitHub, private first: nothing is pushed yet and the repo has no remote policy. Pushing also starts the release workflow, which tags every branch push.
- [ ] Run the new workflows on GitHub for the first time and fix what they turn up: `ci.yml` and `release.yml` were syntax checked and shellchecked offline only, and the pinned action majors (`checkout@v5`, `setup-node@v5`) were not checked against current releases. Also confirm the default branch is `main` and that Actions may write contents and packages.
- [x] Native Windows and macOS support, following [plans/cross-platform.md](plans/cross-platform.md): CI matrix, portable file layer, paths, encrypted file store with keyring or key file, loopback login proxy, docs. Written and tested offline only. Windows and macOS CI results and the manual checks below are still to come. Research is in [research/cross-platform.md](research/cross-platform.md).
- [ ] Manual verification on real machines, each on a secondary Amazon account (full steps and expected results are in the manual checklist of [plans/cross-platform.md](plans/cross-platform.md)). Until each is answered, the matching doc statements stay UNVERIFIED:
  - M1 to M3 (Windows, macOS): install the packed tarball, `doctor` shows backend `file` and a keyring key, `login` at `http://127.0.0.1:3350/` works with no firewall prompt, and `--lan` works only at the printed IP.
  - M4 and M5 (macOS, Linux desktop): a locked keychain or Secret Service gives a clear error within about 6 seconds and the process exits. M5 asks whether other Node programs can read the keychain item without a prompt, which the safety threat table marks UNVERIFIED.
  - M6 and M7 (Windows): the Credential Manager entry is a short key and `session.enc` is opaque, and deleting the entry gives a clear error with `session.enc` untouched.
  - M8 and M9 (Windows, macOS): a harmless write leaves a snapshot and audit line under the config directory with colon free names, and PowerShell and cmd output is clean, with `--json` stdout parseable.
  - M10 (Windows): `ALEXACTL_SESSION_KEY_FILE` from `session keygen` works with no Credential Manager use.
  - M11 (Linux headless): the SSH forward with equal local ports works, and a different local port visibly misroutes.
  - M12 and M16 (Linux with pass, WSL2 with pass): an existing entry works unchanged and its bytes are the same after a refresh.
  - M13 (Windows): install from GitHub Packages with `%USERPROFILE%\.npmrc` under a user name with a space.
  - M14 (Linux headless): with no keyring and no `pass`, `doctor` and `login` print the options and write nothing.
  - M15 (Windows): note any antivirus block of the native keyring module.
  - M17 (Linux with pass): `session migrate` dry run, `--yes`, then `--remove-source --confirm <entry> --yes`, then `doctor`.
  - M18 (Linux): a stale `ALEXACTL_SESSION_KEY` over a keyring key makes `doctor` warn and the decrypt error names the key mismatch.
- [ ] Wave 3 deferred and open items for the cross-platform branch:
  - Done: `continue-on-error` is removed, so all six CI cells block the `main` tag and publish (plan commit 7).
  - The end to end fixtures in `tests/support/fixtures` are UNVERIFIED: hand-written from documented shapes, never recorded from a live account, and they stay so until recorded with `doctor --online` on a secondary account. Passing e2e tests prove the CLI wiring against those shapes, not Amazon's behaviour.
  - Opt-in live tests (`tests/live`, `npm run test:live`) exist but have never been run against a real account; they need `ALEXACTL_LIVE=1` and a stored session, and are read only.
  - A relative `ALEXACTL_CONFIG_DIR` is now a `ConfigError` (exit 7), an exception to "identical paths" for existing users; an empty value still counts as unset. Every caller reaches `resolvePaths()` through `defaultDeps()`, `configDir()` or `configPath()`, and `main()` maps the error to exit 7, which a test in `src/cli/__tests__/main.test.ts` now covers. Note that this also stops `--version` and `doctor`, because the paths are resolved before commands run.
  - Accepted leak: a keyring probe that hangs leaves its `session-key-probe-*` entry in the keyring, because the abandoned native call cannot be cancelled. The process still exits within the probe timeout. Delete such entries by hand if you see them.
  - Unverified until the first push: the tarball smoke step (pack, global install, `alexactl --version`) and the Windows `RUNNER_TEMP` paths it uses.
  - Manual checklist M1 to M18 on real Windows, macOS and Linux machines: see the summary in the item above and the full steps in [plans/cross-platform.md](plans/cross-platform.md).
- [ ] Package hosting and signing: the `.deb` and `.rpm` on GitHub Releases are unsigned and there is no apt or yum repository. Add repository hosting and signing (GPG).
- [ ] Decide cosmiconfig versus a hand-rolled loader: only an explicit path is loaded, so the library mostly adds weight (ADR risk R9 calls it the weakest decision).
- [ ] Consider `recommendedTypeChecked` ESLint: the default set misses floating and misused promises, and a dropped `await` on a write path can silently skip or apply a call.
