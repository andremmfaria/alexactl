# Todo

State on 2026-11-29: `main` is at 53091f6 and version 0.2.2 is released (tag, GitHub Release with deb and rpm assets for amd64 and arm64, npm package on GitHub Packages). 462 tests pass in 42 suites plus 33 mocked end to end tests on all six CI cells (ubuntu, macOS, Windows by Node 22 and 24). Nothing has run against a live Amazon account.

## Done

- [x] Research: Alexa endpoint fixes, patterns and libraries, cross-platform storage, Windows and macOS packaging (`docs/research/`). Single-source claims, none verified live.
- [x] ADR 0001, three fix reviews (safety, correctness, maintainability) and the cross-platform plan with two reviews (`docs/decisions/`, `docs/plans/`).
- [x] Original JavaScript tool, then the TypeScript port: gateway facade, capability ports, decorators, adapters, zod config, pino logging, Jest ESM.
- [x] Reads and safety: classified HTTP failures (403 is ambiguous), inventory via `getSmarthomeDevicesV2` with zod wire schemas, groups read via GraphQL, agent self-identification, `inventory stale`, `--yes` as the only consent, dry runs leave the session alone, pre-delete snapshots, `doctor` with opt-in `--online` probes.
- [x] Experimental writes and their safety net: device delete via `forgetEndpoint`, group writes via GraphQL, routine writes via the behaviors API with the alexactl export format, `--confirm <id>` for deletes, audit log, experimental flagging.
- [x] Wave 1 review fixes: first-key race check after a first save, no JSON parse text in errors, proxy bind rules enforced, anchored listen-error logging, normalised config dir for the keyring account, `doctor` permission warnings, tag job gated on CI for `main`.
- [x] Native Windows, macOS and Linux support: portable private file layer, platform paths, `SecretStore` with encrypted file store (AES-256-GCM), OS keyring key, key file and env key providers, `pass` kept as a legacy backend, `session migrate`, `session keygen`, loopback login proxy with `--lan`. CI matrix is blocking on all six cells.
- [x] Mocked end to end tests (`tests/e2e`) run the built CLI on every OS against a network mock that blocks real traffic, and opt-in live tests (`tests/live`, never in CI) exist and are skipped by default.
- [x] Bug found and fixed before the first login: the refreshed cookie was saved from the `macDms` argument and would have overwritten the session with a stub. It now saves `cookieData` only when `localCookie`, `refreshToken` and `loginCookie` are present, and never on a dry run.
- [x] Entry point `src/index.ts`, package `@andremmfaria/alexactl`, MIT license, README shortened with details moved into `docs/`, install guide (`docs/install.md`).
- [x] Repository created on GitHub (private) with description and topics. Releases 0.1.0, 0.2.0 and 0.2.1 published, tags created by `release.yml`, packages on GitHub Packages.
- [x] Linux packages: `.deb` and `.rpm` built with nfpm for amd64 and arm64 in CI, container smoke tests, attached with `sha256sums.txt` to the release for the tag (0.2.1).
- [x] System config layer `/etc/alexactl/config.json` (lowest precedence), shipped by the deb and rpm with `secretBackend: pass`, which also depend on `pass`. Released in 0.2.2. The rpm also requires `util-linux`: on minimal Fedora the `pass` script needs `getopt` and otherwise hangs.
- [x] Git history rebuilt with commit authorship as Andre Faria, `(type): message` commit convention.

## In progress

- [ ] Windows and macOS packages on branch `desktop-packaging` (983f8d3, pushed, unreviewed): bundled-Node archives, Inno Setup EXE, `.pkg` and a Homebrew formula in `Formula/`. The build was stopped before CI finished, so none of it has run on a real runner. A CI re-run was started on the branch; next: fix what it turns up (edit here, build on devel), then decide on merging. All of it is unsigned.

## Remaining, in order

- [ ] First live login on a secondary Amazon account (headless Linux, `pass` backend, `127.0.0.1` proxy with an SSH forward on the same local port): nothing past the offline suite is proven until a real session exists. Then `login check`, `doctor --online`, and `inventory` twice to confirm the cookie refresh keeps the session.
- [ ] Record the `doctor --online` responses as fixtures, replacing every UNVERIFIED hand-written one in `tests/support/fixtures` and the unit tests: green tests currently say nothing about what Amazon sends.
- [ ] Live test in the safe order from the safety review ([safety.md](safety.md)): read-only calls, then rename, then group create, update and delete on a throwaway, then `forgetEndpoint` on a throwaway device, routines last. The experimental commands keep their label until they pass.
- [ ] Verify the `Routines-Version` header (`3.0.264101`) and the sensitive keyword list against real routines.
- [ ] Resolve the reachability source (a separate optional GraphQL query) and room data: reachability is `unknown` and room is empty for every smart home device, which weakens stale detection.
- [ ] Manual checks on real Windows and macOS machines, each on a secondary account (steps M1 to M18 in [plans/cross-platform.md](plans/cross-platform.md)): real keyring round trip, Keychain and Credential Manager prompts, firewall behaviour on the loopback bind, the real session size, install from GitHub Packages with a space in the user name. Until answered the matching doc statements stay UNVERIFIED.
- [ ] Manual check of the deb on a real host: `gpg`, `pass init`, `alexactl login`, `doctor`. The CI smoke test only proves the pass backend is selected with an uninitialised store. The rpm is only smoke tested on Fedora in a container.
- [ ] Login proxy timeout (about 10 minutes): the proxy still waits forever.
- [ ] `alexactl doctor` hangs while `pass` hangs (a locked or broken GPG agent): add a timeout on the pass probe and report it as a failed check.
- [ ] Extend the log redactor: `refresh_token`, `access_token`, `Set-Cookie`, `Atna|` and `Atnr|` patterns, and run top-level error output through it.
- [ ] Refresh-token paste login fallback for when the proxy flow is blocked.
- [ ] Fix the stale doctor wording found while testing: a relative `ALEXACTL_CONFIG_DIR` stops `--version` and `doctor` before any check, so `doctor` cannot show a failed `config dir` line.
- [ ] Triage `npm audit` (21 moderate and low vulnerabilities reported): find which are reachable and which are dev-only.
- [ ] Test on Node 26: `@tsconfig/node26` is the base config and Jest ESM, `--experimental-vm-modules` and `engines` are untested there.
- [ ] Watch alexa-remote2 upgrades (issue 319, the phoenix 403, the GraphQL migration), pin `alexa-remote2` and `alexa-cookie2` to exact versions, and prepare a drop-in GraphQL adapter for device state.
- [ ] Package hosting and signing: deb and rpm are unsigned and there is no apt or yum repository. Add repository hosting and GPG signing.
- [ ] Windows and macOS distribution beyond the branch: code signing and notarization (needs an Apple Developer ID and a Windows signing certificate or Azure Artifact Signing), MSI via WiX if an MSI is required, winget and Scoop (winget needs a public download URL, so a public repository), Homebrew tap decision (explicit-URL tap in this repo or a `homebrew-alexactl` repo), universal2 macOS build.
- [ ] Decide repository visibility: private today, which blocks winget and complicates Homebrew downloads of release assets.
- [ ] Decide cosmiconfig versus a hand-rolled loader: only an explicit path is loaded, so the library mostly adds weight.
- [ ] Consider `recommendedTypeChecked` ESLint: the default set misses floating and misused promises, and a dropped `await` on a write path can silently skip or apply a call.
- [ ] Accepted risks, no work planned: a hung keyring probe can leave a `session-key-probe-*` entry in the keyring (delete by hand), and e2e fixtures stay hand-written until recorded live.
