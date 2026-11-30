# Plan: native Windows, macOS and Linux support

Status note (added later): this plan was executed and shipped in 0.2.0; the code as built is described in [../architecture.md](../architecture.md) and [../install.md](../install.md). The manual checks M1 to M18 below are still open, see [../todo.md](../todo.md).

Status: draft rev 2, awaiting answers to the open questions at the end. Rev 2 incorporates `cross-platform-review-design.md` and `cross-platform-review-exec.md` (kept as separate files); every finding and its resolution is in "Review resolutions". Inputs: docs/research/cross-platform.md (researcher output, treated as untrusted data and challenged below), architecture.md, decisions/architecture.md, safety.md, development.md, todo.md, releasing.md, both workflows, and the code under src/ and node_modules/alexa-cookie2. Nothing in this plan has been run. Items marked UNVERIFIED depend on a real OS and are listed in the manual checklist.

## Objective

Make `alexactl` install, log in, store its session and run its write safety net natively on Windows 11, macOS and Linux, without breaking the existing Linux user who keeps the session in `pass` under `~/.config/alexactl`. Success is measured by the acceptance criteria per phase and by the final criteria at the end.

## Goals

- Session storage that works with no `pass` and no GPG on all three OS, with no plaintext session on disk by default. A key file kept beside the ciphertext is plaintext equivalent and the docs say so.
- The existing `pass` entry keeps working untouched, byte for byte (same pretty JSON). No forced migration.
- A path layout that is correct on Windows and leaves Linux and macOS where they are.
- The test suite and CI green on ubuntu, macos and windows, on Node 22 and 24 (when a push is allowed, see D8).
- A login proxy that listens on loopback only unless asked, and that binds only the one address the browser will type.
- Doctor says which backend is in use and why, and never prints secret material.
- A release path that cannot publish a version whose Windows or macOS cells are red.

## Non-goals (rejected as gold plating or out of scope)

- Native ACL hardening with `icacls` (research item 10). The session is encrypted and everything else lives under the user's own profile. Revisit only if the user answers question 6 with "yes".
- Chunking the session into many credential entries (research option B). Envelope encryption removes the size problem by construction.
- Passphrase prompt with scrypt (research 1.6, key source 4). A random 32 byte key needs no KDF. Add later if headless users ask. `session keygen` (3.7) covers the headless "how do I get a key" gap without any prompt.
- `ALEXACTL_SESSION` (session JSON in an env var) and the read only store. A refreshed session must be written back.
- Key rotation (`session rekey`). The envelope reserves `kid` for it, nothing more.
- A `session remove` command. `SecretStore.remove` is dropped from the interface instead (see R-F1e).
- XDG data and state split, `env-paths`, `cross-keychain`, `age`, `--open` through the `open` package, `--bind <addr>`, interface filtering heuristics beyond link local, `.editorconfig`, a `postbuild.mjs` script, arm64 and Intel runner jobs.
- Proxy idle timeout and the broad log redactor gaps in todo.md. Exception: the new env var names are added to the redactor (3.4), because this work creates that surface.
- Any call to Amazon. Nothing in this plan needs a live account.
- Memory hygiene claims. Node cannot zeroize strings; the docs say residue, swap and core dumps are out of scope.

## Challenges to the research

| Claim | Verdict | Consequence |
|---|---|---|
| Windows credential blobs are limited to 2560 bytes and `@napi-rs/keyring` writes UTF-16, so 1280 characters | Limit is documented by Microsoft. The UTF-16 detail is single source and the real session size was never measured. The design must not depend on either. | Store only a 32 byte random key in the keyring. The encrypted session lives in a file. Manual checklist M6 records the actual size. |
| Keyring on Linux silently falls back to kernel keyutils, which is lost at reboot | Documented in the library README, and the dangerous case. | Always pin `linux.store: "secret-service"`. The published 2.1.2 typings confirm the option (exec review E-P3.5). Requiring an unavailable store throws, which is the behaviour wanted. |
| Config on `%APPDATA%` (roaming) | Wrong for this tool. Roaming would deliver an undecryptable `session.enc` to other machines and spread machine local audit evidence. | Windows uses `%LOCALAPPDATA%\alexactl` for everything. Confirmed right by the design review (F8). |
| macOS config to `~/Library/Application Support/alexactl` plus legacy detection | Adds a migration rule and doctor text for a cosmetic gain. | Recommended: macOS keeps `~/.config/alexactl`. Decision D3. |
| Replace inline `postbuild` with `postbuild.mjs` | The one liner survives cmd.exe and bash (exec review agrees), `chmodSync` on Windows does not throw. | No change unless the Windows CI job shows a failure. |
| Harden `safe()` for reserved names and trailing dots | Verified in `snapshot.ts`: the file name is `<iso with : and . replaced by ->-<op>-<safe label>.json`, so it starts with a digit and never ends in a dot. `safe()` maps everything outside `[A-Za-z0-9._-]` to `_`. | One pinning test, no code change. |
| Auto copy from `pass` on first read | A load that writes is surprising. | Migration is explicit: `alexactl session migrate`. Decision D4. |
| `localhost` is an acceptable proxy URL | Wrong. Verified in `alexa-cookie2/lib/proxy.js` lines 75, 233, 280, 459, 481: every match is a strict string equality of the Host header with `${proxyOwnIp}:${proxyPort}`. A browser that types `localhost:3350` falls through `router()` to the proxy-to-Amazon branch and shows a wrong Amazon page, not an error. | `proxyOwnIp` must equal exactly the host and port the browser types. Loopback default is the literal `127.0.0.1`. See Phase 4. This closes the old item 4.2 and corrects every earlier `localhost` remark in this plan. |
| Jest runs on Windows without `cross-env` | Plausible, unverified until a Windows run. | Phase 0 turns this into a fact, or injected `platform` tests cover it when no push is allowed. |

## Decisions needed (recommendation each)

| # | Decision | Options considered | Recommendation and reason |
|---|---|---|---|
| D1 | Default session store on a new install | (a) keyring holding the whole session, (b) keyring holds a key plus encrypted file, (c) encrypted file with key in a file in the config dir, (d) `pass` everywhere | (b). (a) fails on Windows size and on headless Linux. (c) is plaintext equivalent because key and ciphertext sit side by side, so it must not be a silent default. (d) is not native on Windows. |
| D2 | What happens with no keyring and no key on a new install | silent plaintext, error, interactive prompt | Error that lists the options: install a Secret Service, run `alexactl session keygen --out <file>` and set `ALEXACTL_SESSION_KEY_FILE`, set `ALEXACTL_SESSION_KEY`, or use `pass` (non Windows). The text also names the cases where Credential Manager or Secret Service are unreachable (scheduled task not logged on, service, SSH session without a D-Bus session bus). No plaintext mode exists in this plan. |
| D3 | Directories | research: per OS convention, env-paths. Alternative: Windows only change | Linux and macOS: `~/.config/alexactl` (unchanged). Windows: `%LOCALAPPDATA%\alexactl` when set, non empty and absolute, else `<home>\AppData\Local\alexactl`. `ALEXACTL_CONFIG_DIR` still means "everything lives here" and must be non empty and absolute. `XDG_CONFIG_HOME` is not read. |
| D4 | Migration from `pass` | auto copy on read, explicit command, none | Explicit `alexactl session migrate [--overwrite] [--remove-source --confirm <entry>] --yes`. Auto selection keeps using `pass` while `session.enc` does not exist and the legacy entry does. `--remove-source` is off by default and needs `--confirm <entry name>` because agents can supply `--yes`. |
| D5 | Selection mechanism | per call probing only, config key | Config key `secretBackend: "auto" | "pass" | "file"` (env `ALEXACTL_SECRET_BACKEND`). Explicit values never fall back. Key source is separate: `ALEXACTL_SESSION_KEY`, then `ALEXACTL_SESSION_KEY_FILE`, then keyring. Selection runs once per process, lazily (3.5). |
| D6 | Proxy bind default | keep 0.0.0.0, 127.0.0.1 default with `--lan` | 127.0.0.1 default (bind and Host identity are the same string). `--lan` binds only the single address that is also `proxyOwnIp`, never 0.0.0.0, with a cleartext warning. Docs show `ssh -L 3350:127.0.0.1:3350` with the local port equal to `proxyPort`. A set non loopback `proxyOwnIp` without `--lan` is an error naming the flag. This is a visible behaviour change, see question 3. |
| D7 | New dependency | `@napi-rs/keyring`, keytar (archived), cross-keychain | `@napi-rs/keyring` pinned exact, version at least 2.1.2 (1.x has no option bag, so no Linux pin), `AsyncEntry` API, imported lazily. Only new runtime dependency. See question 8. |
| D8 | Branch, push and release policy | push a feature branch, merge locally | All work on a feature branch (suggested `feat/cross-platform`), never directly on `main` (the local checkout currently shows `main`, create the branch first). `main` is pushed only after the six matrix cells are green on the branch tip. A feature branch push creates one permanent tag `<branch>-<version>` at the first pushed commit (harmless, user may delete it). Pushing `main` publishes the package version to GitHub Packages regardless of the matrix, because `publish` only `needs: tag` (verified in release.yml), so the plan adds a needs-gate (commit 5, user decision on question 1b). See "Branch, push and release policy". |
| D9 | Where key and file may disagree | trial decrypt, key id | Cleartext `kid` in the envelope (first 8 bytes of SHA-256 of the key, hex) so "wrong key" and "tampered file" are distinguishable and a future rekey needs no trial decryption. |

Steelman of D1(b) being wrong: a keyring item plus a file is two things to lose, and an attacker running as the same user can read both. True, and equally true of every keychain item on macOS and Linux. The gain is no size limit, one format on three OS, one headless path. The design review adds that `pass` with a passphrase gated GPG key and a short agent cache TTL is strictly stronger against same user malware than a keyring key unlocked for the whole login session, so legacy `pass` is not framed as a downgrade (doctor reports it as `ok`, not `warn`). If the user prefers simplest, the fallback is to store the session directly on macOS and Linux and only use the file on Windows, at the cost of two code paths.

## Threat model for the new store (goes into safety.md, Phase 5)

| Adversary | Protected? | Reason |
|---|---|---|
| Stolen disk, laptop image, cloud or Time Machine backup of the home dir | Yes, if the key is not in the same backup | `session.enc` is AES-GCM. The key lives in the OS keyring tied to the user login. |
| Backup that includes `ALEXACTL_SESSION_KEY_FILE` | No | Key and ciphertext travel together, equivalent to plaintext. Doctor warns when the key file is inside the config dir. |
| Roaming profile or synced config dir | Fails closed | `%LOCALAPPDATA%` is not roamed. A synced `ALEXACTL_CONFIG_DIR` delivers a file without its key, unreadable, never leaked. |
| Other OS users on the machine | Mostly | 0600 and 0700 on POSIX, default profile ACLs on Windows, per user keyring. Not a boundary against root or Administrator. Doctor warns on win32 when the config dir is outside the home dir. |
| Same user malware or a malicious npm postinstall script | No | It can read the file and ask the keyring. On macOS the keychain item names the creating binary, which is `node`, so other Node programs may read it without a prompt (UNVERIFIED, M5). |
| Same user process reading env | No | `ALEXACTL_SESSION_KEY` is visible in `/proc/<pid>/environ` and inherited by children. Prefer the `_FILE` variant. |
| Memory scraping, swap, core dumps | No | Out of scope in Node. Best effort `fill(0)` of the key Buffer only. |
| An AI agent or script with shell access | Not protected | It can read the key file and the keyring like the user. Do not put the key in an environment handed to an agent. |
| Swapped or tampered `session.enc` | Detected | GCM tag and `kid` fail. Rollback to an older valid file is not detected (no counter, low value, the session is revocable at Amazon). |
| Another local user squatting the proxy port on a shared host | Not solved | Exists today, loopback does not remove it. `EADDRINUSE` is a hard failure with a message. Do not claim loopback makes login multi user safe. |

## Interfaces

```ts
// src/utils/paths.ts
export interface PathInput {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
}
export interface Paths {
  configDir: string;
  configFile: string;   // <configDir>/config.json
  snapshotsDir: string; // <configDir>/snapshots
  auditFile: string;    // <configDir>/audit.jsonl
  sessionFile: string;  // <configDir>/session.enc
}
// Defaults: platform = process.platform, env = process.env, home = os.homedir().
// Env derived dirs (ALEXACTL_CONFIG_DIR, LOCALAPPDATA) must be non empty and absolute for the injected platform, else ignored (LOCALAPPDATA) or ConfigError (ALEXACTL_CONFIG_DIR).
// Uses path.win32 or path.posix by platform so tests on Linux can cover Windows.
export function resolvePaths(input?: Partial<PathInput>): Paths;
// config.ts keeps exporting configDir(env) and configPath(env) as thin wrappers calling resolvePaths({ env }).
```

```ts
// src/utils/privateFs.ts  (mode arguments apply on POSIX, harmless no-ops on win32)
export function ensurePrivateDir(dir: string): void;                       // recursive, 0o700
export function writePrivateFile(file: string, data: string | Buffer, opts?: { exclusive?: boolean }): void; // 0o600, flag "wx" when exclusive
export function appendPrivateLine(file: string, line: string): void;       // 0o600, creates the dir
// Added in commit 10, not before, because its first consumer is the file store:
export interface AtomicFsDeps {
  fs?: Pick<typeof import("node:fs").promises, "writeFile" | "open" | "rename" | "unlink">;
  sleep?: (ms: number) => Promise<void>;   // retry waits use this, so tests never wait real time
  platform?: NodeJS.Platform;
}
export async function writeFileAtomic(file: string, data: string | Buffer, deps?: AtomicFsDeps): Promise<void>;
// unique temp name in the same dir (pid, random suffix, 0o600), fsync, rename; on win32 retry rename 5 times, 50 ms apart, on EPERM, EBUSY, EACCES; temp file removed on failure
```

```ts
// src/session/secretStore.ts
export type BackendId = "pass" | "file";
export interface Probe { available: boolean; detail: string } // detail never contains secret material
export interface SecretStore {
  readonly id: BackendId;
  readonly location: string;       // pass entry name or file path, for doctor
  probe(): Promise<Probe>;         // presence only, never decrypts, never prompts
  get(): Promise<string | null>;   // null only when nothing is stored
  set(value: string): Promise<void>;
}
// No remove(). PassSecretStore exposes remove through the separate PassRemover interface used only by migrate.
// src/session/pass.ts: PassClient stays exactly { passShow, passInsertMultiline }. New in the same file:
export interface PassRemover { passRemove(entryName: string): Promise<void> }  // pass rm -f
export const passRemover: PassRemover;
// src/session/passSecretStore.ts   PassSecretStore(entryName, pass: PassClient = passClient); refuses to construct on win32; value is JSON.stringify(payload, null, 2) exactly as today
// src/session/fileSecretStore.ts   FileSecretStore(file, keys: KeyProvider, deps?: AtomicFsDeps)
```

```ts
// src/session/keyProvider.ts
export interface KeyProvider {
  readonly id: "env" | "keyfile" | "keyring";
  probe(): Promise<Probe>;                 // keyring: real create-or-read of a throwaway account then delete; env and keyfile: presence and length
  getKey(): Promise<Buffer | null>;        // null ONLY when no entry exists. Locked keyring, D-Bus failure, access denied THROW (KeyringError). Wrong length is ConfigError.
  getOrCreateKey(): Promise<Buffer>;       // keyring: serialised in process by a promise, getKey, else write a random key, then READ BACK and return what was read. env and keyfile: return the key or throw ConfigError when absent.
}
export function envKeyProvider(env?: NodeJS.ProcessEnv): KeyProvider | null;     // ALEXACTL_SESSION_KEY, base64, 32 bytes
export function keyFileProvider(env?: NodeJS.ProcessEnv): KeyProvider | null;    // ALEXACTL_SESSION_KEY_FILE, trimmed
// Added in commit 13 (needs keyringProvider), not in commit 11:
export function keyringProvider(opts?: { load?: () => Promise<KeyringModule>; platform?: NodeJS.Platform; account?: string }): KeyProvider;
export function chooseKeyProvider(env?: NodeJS.ProcessEnv): KeyProvider;         // env, then keyfile, then keyring
```

Keyring details: service `alexactl`, account `session-key`, or `session-key:<first 8 hex of sha256(configDir)>` when `ALEXACTL_CONFIG_DIR` is set, so profiles do not share one key. Uses `AsyncEntry` (promise API, `getSecret` resolves `null` when absent and rejects when locked, `setSecret(Uint8Array)` so no base64 round trip), with `new AsyncEntry("alexactl", account, { linux: { store: "secret-service" } })` on every platform (the option bag is accepted everywhere). Construction can throw as well as the first call, so both sit in the same try that maps to `KeyringError`. No call into the native module is wrapped in a timeout (see Timeouts).

Envelope, written by `FileSecretStore.set` through `writeFileAtomic`, compact JSON, never pretty:

`{"v":1,"alg":"aes-256-gcm","kid":"<16 hex>","iv":"<b64 12 bytes>","tag":"<b64 16 bytes>","ct":"<b64>"}`

- `kid` is cleartext: first 8 bytes of SHA-256 of the raw key, hex.
- AAD is the byte string `"alexactl-session" 0x00 v 0x00 alg 0x00 kid` (decimal `v`), so editing `v`, `alg` or `kid` fails authentication instead of merely failing to parse.
- Fresh random 12 byte IV on every write, `createDecipheriv(..., { authTagLength: 16 })` and the tag length is checked to be 16 before decrypting.
- Reader rejects files over 1 MiB before parsing, and rejects missing or extra fields.
- Errors, each distinct and none containing key, `kid`, ciphertext or session text: (1) unknown `v`: "session.enc was written by a newer alexactl (format v<N>); upgrade alexactl, the file was not touched" and it never suggests overwriting, fail closed. (2) known `v`, `kid` differs from the active key: `AuthExpiredError` "session.enc was encrypted with a different key than the active key source (<source>); check ALEXACTL_SESSION_KEY or the key file, or run alexactl login to replace it", and if a legacy pass entry exists the message also names it. (3) `kid` matches, tag fails: "session.enc is corrupted or was modified; run alexactl login to replace it". (4) file exists but no key: message names the key source options and does not create a key. The file is never deleted automatically.
- Write order for a first save is fixed: `getOrCreateKey` (create and read back), encrypt, `writeFileAtomic`. A crash after the key and before the file leaves only an unused key. Test with an injected failing atomic write.
- Saves inside one process are serialised by a promise chain in `FileSecretStore.set`. Across processes the last writer wins, so an older rotated refresh token can land on disk; the `pass` store has the same flaw today, so it is not a regression, and safety.md says so.
- `Buffer.fill(0)` of the derived key buffer in a `finally`, documented as best effort.

```ts
// src/session/sessionStore.ts
export function createSessionStoreFrom(secret: SecretStore, opts?: { compact?: boolean }): SessionStore; // pass: pretty (default), file: compact
export function createSessionStore(passEntryName: string, pass?: PassClient): SessionStore; // unchanged signature, unchanged bytes
// src/session/selectStore.ts
export interface StoreSelectionInfo { backend: BackendId; location: string; reason: string; keySource?: "env" | "keyfile" | "keyring"; legacy: boolean; notes: string[] }
export interface StoreSelection { store: SessionStore; info: StoreSelectionInfo }
export async function selectSessionStore(config: Config, paths: Paths, deps?: SelectDeps): Promise<StoreSelection>;
// src/session/lazySessionStore.ts
export interface LazySessionStore extends SessionStore { describe(): Promise<StoreSelectionInfo> } // rejects with the selection error (ConfigError text of D2)
export function createLazySessionStore(select: () => Promise<StoreSelection>): LazySessionStore;  // load and save await one memoised promise
```

`SessionStore` itself is unchanged, so every existing fake keeps compiling. `ProgramDeps.createSessionStore(config): SessionStore` stays synchronous and returns a `LazySessionStore`; the memo and `paths` live in the `defaultDeps` closure, next to `adapter` (program.ts), and both `createSessionStore` and the store passed into `RemoteLibAdapter.connect` come from that one memo, so doctor, login and gateway see the same backend. `program.test.ts` fake deps are unaffected. Doctor receives the lazy store as `DoctorContext.store` and narrows with a type guard on `describe`.

### Timeouts and process exit

- No timeout around real `pass show`, `pass insert`, or any real keyring `getSecret` or `setSecret`. A pinentry or unlock dialog needs a human, and `Promise.race` cannot cancel a native call anyway.
- Only probes have a 5 second timeout, and a probe never decrypts: the `pass` probe checks that `pass` answers `--version` and that `<PASSWORD_STORE_DIR or ~/.password-store>/<entry>.gpg` exists (the child is killed on timeout); the keyring probe does a create-or-read plus delete of a throwaway account, and a timeout there only produces a message, the pending native call is abandoned.
- The CLI entry calls `process.exit(code)` after output is flushed (explicit exit), so a native call still pending after a probe timeout cannot keep `doctor` alive. Test: a fake keyring whose probe never settles, `runDoctor` returns within the timeout and the entry point exits.
- Backend selection runs once per process (memo). In `auto`, `pass` is chosen by the entry file existing, with no decrypt, so there is no double decryption or double pinentry.

### Selection rules (`selectSessionStore`)

1. `secretBackend: "pass"`: `PassSecretStore`, error on win32. `"file"`: `FileSecretStore` with `chooseKeyProvider`. Neither falls back.
2. `"auto"`: if `session.enc` exists, use the file store (if its key is missing or wrong and a pass entry file exists, the error message names the pass entry). Else if the platform is not win32, `pass` answers its probe, and its entry file exists, use `pass`. Else, for a new install: if `passEntryName` was set explicitly (env `ALEXACTL_PASS_ENTRY_NAME` or key present in `config.json`; implementer checks whether `loadConfig` can tell, UNVERIFIED, else env only) and `pass` is available on a non win32 host, use `pass` for the first login; otherwise use the file store when the key provider probe passes; otherwise throw `ConfigError` with the D2 text.
3. `login` prints one stderr line naming the chosen backend and location, so nobody learns it from doctor weeks later.
4. A dry run never creates a key: `getOrCreateKey` is reachable only from `FileSecretStore.set`, `session migrate` and `session keygen` is separate (file only). `persistSession` false (program.ts line 167, remoteLib.ts line 199) never reaches `set`. Test with a spy key provider across a dry run write command.

## Branch, push and release policy

- Work on a feature branch. Never commit to `main` for this plan.
- Two modes, chosen by question 1:
  - Push allowed: push the feature branch only. One permanent tag `<branch>-<version>` appears at the first pushed commit; later pushes at the same version do not move it. `ci.yml` runs on push and pull request, so opening a PR doubles the six cells per push; prefer push only. `gh run view --log-failed` (run by the user or by an agent with `gh` auth) is the source of the Phase 1 worklist.
  - No push: every item that needs Windows or macOS CI is skipped and flagged (commits 6, 7, 19). Windows behaviour is covered only by injected `platform` tests plus the manual checklist. The CI YAML (commit 2) is still committed, syntax checked offline, flagged untested.
- Rule: `main` is pushed only after the six matrix cells are green on the feature branch tip and the manual checklist items the user chose are answered. Commits 7 and 19 are user gated steps (two consecutive green runs need a person watching), not agent steps.
- Release interaction (verified in release.yml): `publish` has `needs: tag` only and runs on `refs/heads/main`, so a `main` push publishes the version in `package.json` to GitHub Packages even with red Windows or macOS cells, and 0.1.0 would ship if never published. Mitigation in commit 5: make `ci.yml` also trigger on `workflow_call` and add a job `ci: uses: ./.github/workflows/ci.yml` to `release.yml` with `publish: needs: [tag, ci]`. Cost: CI runs twice on `main` (acceptable). Alternative if the user dislikes the duplicate: rely on the rule above only. Recommendation: add the gate.
- Version policy: this change adds a runtime dependency, changes the proxy default and renames doctor checks, so it is a minor bump to 0.2.0. One `(chore)` commit (20) edits `package.json` `version` and `VERSION` in `src/utils/types.ts` together (releasing.md requires both), with `package-lock.json` version fields if `npm version --no-git-tag-version` is used. It lands last, after docs, so the tag of any pushed feature branch tip is `<branch>-0.2.0` and the feature branch never carries the 0.1.0 tag after that point (a first push earlier than commit 20 creates `<branch>-0.1.0`, harmless).
- CI job name: `Gates (${{ matrix.os }}, Node ${{ matrix.node }})`. Required status checks, if a branch protection rule is created, are the two ubuntu names: `Gates (ubuntu-latest, Node 22)` and `Gates (ubuntu-latest, Node 24)`. The old names `Gates (Node 22)` and `Gates (Node 24)` stop reporting, so any existing rule requiring them must be updated first (todo.md says no remote policy exists yet, so this is cheap now).

## Phases

Effort: S under half a day, M 1 to 2 days, L 3 days. Owner for every item is the Craftsman role unless stated. Every commit ends with the five gates (`typecheck`, `lint`, `format:check`, `test`, `build`) passing on the feature branch, run by the owner and re-run by the orchestrator. Calendar time for CI round trips (three OS times two Node versions, several minutes per run, one run per fix) is budgeted separately from effort.

### Phase 0: make Windows and macOS measurable (S+S, 0.5 day, 0.2 needs question 1 to be observed)

Why first: nothing else can be verified on this host, and CI is the only Windows and macOS machine. Expect red jobs, made non blocking so ubuntu stays the gate.

- 0.1 `.gitattributes` with `* text=auto eol=lf`, then `git add --renormalize .` (expected empty). Commit 1.
- 0.2 CI matrix in `.github/workflows/ci.yml`: `os: [ubuntu-latest, macos-latest, windows-latest]` times `node: [22, 24]`, job name `Gates (${{ matrix.os }}, Node ${{ matrix.node }})`, `defaults.run.shell: bash`, `fail-fast: false`, `workflow_call` trigger added in commit 5. Typecheck, lint and format-check only where `matrix.os == 'ubuntu-latest'`. Test, build and `node dist/index.js --version` on all six; `npm test` stays unwrapped (it is shell neutral). `continue-on-error: ${{ matrix.os != 'ubuntu-latest' }}` at job level (GitHub may still draw the cell red, so use logs, not the icon). Pack and install smoke step, bash only, forward slashes: `npm pack`, then `npm i -g ./andremmfaria-alexactl-*.tgz --prefix "$RUNNER_TEMP/p"`, then run `"$RUNNER_TEMP/p/alexactl" --version` on posix and `"$RUNNER_TEMP/p/alexactl.cmd" --version` on windows (UNVERIFIED, iterate in CI). `@swc/core` prebuilds for win32-x64, darwin-arm64, darwin-x64 and linux-x64-gnu are already in the lockfile (exec review), so that risk is low.
- 0.3 (commit 5) the release needs-gate described above, user decision.

Tests: none. Acceptance: ubuntu jobs green in CI when pushed; when not pushed, the YAML passes the same YAML lint as the existing workflows and is flagged untested. The failure list from `gh run view --log-failed` becomes the Phase 1 worklist (pushed mode only). Rollback: revert the commit.

### Phase 1: portable filesystem layer and tests (M+S+S, 1.5 days effort, plus CI round trips)

Depends only on commit 1. Behaviour on Linux does not change. Push mode is needed only for 1.3 and 1.4.

- 1.1 `src/utils/privateFs.ts` (`ensurePrivateDir`, `writePrivateFile`, `appendPrivateLine` only) and its test, then switch `src/gateway/decorators/snapshot.ts` (`ensurePrivateDir` plus `writePrivateFile(file, json, { exclusive: true })`), `audit.ts` (`appendPrivateLine`), `src/cli/commands/routines.ts` (`writePrivateFile`). Keep the wrapped error texts in `snapshot.ts` exactly, tests assert them (`/nothing deleted/`, `/could not append to the audit log/`). `writeFileAtomic` is not added here (no consumer until the file store, see commit 10).
- 1.2 Test helper `src/testing/fsAssert.ts` with `expectPrivateMode(p, kind)`: POSIX asserts `mode & 0o777` equals 0o600 or 0o700, win32 asserts the path exists and is not a symlink. Replace the raw mode assertions in `audit.test.ts` (41, 42), `snapshot.test.ts` (44, 45), `routines.test.ts` (58). `src/testing/**` is excluded from the build.
- 1.3 (pushed mode only, user gated) Fix what the Windows and macOS cells turned up. Known suspects: `fs.rmSync` of temp dirs with `{ recursive: true, force: true, maxRetries: 3 }`; string compares of temp paths (`RUNNER~1` short names, use `fs.realpathSync.native` on both sides or compare `path.basename`); any `/` literal in expectations. The `blocker` tests at `audit.test.ts:86` and `snapshot.test.ts:138` are NOT suspects: verified, they assert on the wrapped message and `mkdirSync` under a regular file throws on Windows too. Add one test pinning the snapshot file name safety through `withSnapshot` for labels `CON`, `a:b`, `x*?<>|`, `..\..\x` and 200 characters (no export of `safe`).
- 1.4 (pushed mode only, user gated) Remove `continue-on-error` after two consecutive green runs of all six cells.

Tests added: `privateFs.test.ts` (`ensurePrivateDir` recursive, `writePrivateFile` exclusive refuses an existing file, `appendPrivateLine` appends and creates); `expectPrivateMode` used for modes. Platform gated: `const posixOnly = process.platform === "win32" ? test.skip : test;` where a real mode is checked.

Acceptance: `npm test` green on ubuntu (and on all six cells in pushed mode); no behaviour change on Linux (snapshot, audit and export outputs unchanged, existing tests pass unmodified apart from the mode assertion swap). Risk: Windows surprises beyond the suspects, bounded to 1 day. Rollback: revert the helper switch commits one by one.

### Phase 2: paths (S+S, 0.75 day, independent of Phase 1 CI results)

Depends on nothing but the feature branch. Not stalled by a red Windows cell (exec review E-P1.7).

- 2.1 `src/utils/paths.ts`, `__tests__/paths.test.ts`. Rules per D3: `ALEXACTL_CONFIG_DIR` wins (non empty, absolute for the injected platform); win32 uses `LOCALAPPDATA` when non empty and absolute, else `<home>\AppData\Local`; everything else `<home>/.config/alexactl`. Defaults `process.platform`, `process.env`, `os.homedir()`, so `config.test.ts` (temp dirs through `ALEXACTL_CONFIG_DIR`) stays valid on Windows. Uses `path.win32` or `path.posix` by injected platform.
- 2.2 `config.ts` `configDir(env)` and `configPath(env)` delegate to `resolvePaths({ env })`; `program.ts` replaces `path.join(configDir(), "snapshots")` and `"audit.jsonl"` with `paths.snapshotsDir` and `paths.auditFile`.

Tests: a table test of inputs (`ALEXACTL_CONFIG_DIR` set, unset, `XDG_CONFIG_HOME` set and ignored, relative and empty values) against the old formula on linux and darwin, asserting equality (the "identical paths on Linux" criterion); win32 with `LOCALAPPDATA`, without it, with a relative or empty one; trailing separators; existing `config.test.ts` unchanged. All by injection, no platform gating.

Acceptance: identical paths on Linux for every existing input (the table test). Doctor `config dir` line is added in 3.6. Rollback: revert.

### Phase 3: secret stores (the bulk, about 6.5 days)

Depends on commit 3 (privateFs) and commit 8 (paths, for `sessionFile`). Every non gated test uses an injected `load` or fake provider and never imports the real native module, so ubuntu never loads it (exec review E-P3.8).

- 3.1 (M) Commit 9: `SecretStore`, `PassSecretStore` (adapter over the unchanged `PassClient`, `pass.ts` gains only `PassRemover`), `createSessionStoreFrom` with `compact` option defaulting to pretty, so the pass entry is byte for byte what it is today. `createSessionStore` keeps its signature, so `sessionStore.test.ts` and four calls in `remoteLib.test.ts` pass unchanged. Tests: the existing five, plus a byte for byte assertion of the string passed to `passInsertMultiline`.
- 3.2 (S) Commit 10: `writeFileAtomic` with `AtomicFsDeps` (injectable fs, sleep, platform). Tests: replaces content, no temp file left on success, old file intact when the write throws, concurrent calls to the same path do not collide (unique temp names), win32 retry covered by injecting a `rename` that fails twice with EPERM and an injected `sleep` that records instead of waiting; real mode check gated by `posixOnly`.
- 3.3 (L) Commit 11: `FileSecretStore`, `KeyProvider` type, `envKeyProvider`, `keyFileProvider`, envelope code using `node:crypto` only; exports no keyring or `chooseKeyProvider` yet. Tests with an in memory fake `KeyProvider` and real temp files: roundtrip; two writes use different IVs; tampered `ct`, `tag`, `iv`, `v`, `alg` or `kid` each fail; unknown `v` gives the newer-version message and never the replace hint; `kid` mismatch gives the wrong-key message and `kid` match with bad tag gives the corrupted message; missing key with existing file fails with the hint and does not create a key; first save order is `getOrCreateKey` then atomic write (injected failing write leaves no `session.enc`); missing file returns null; wrong length key is a `ConfigError`; key file with CRLF or trailing newline is trimmed; file over 1 MiB and extra fields rejected; two overlapping `set` calls serialise; sentinel key, sentinel session and sentinel `kid` never appear in any thrown message (assert on `error.message`).
- 3.4 (M) Commit 12: `npm i --save-exact @napi-rs/keyring@<chosen, at least 2.1.2>` using the npm major that CI ships (npm 10 or 11, to avoid lock churn), record the version in the commit body. Verify the lockfile: `grep -c` greater than 0 for each of `keyring-win32-x64-msvc`, `keyring-darwin-arm64` and `keyring-linux-x64-gnu` in `package-lock.json`, `git diff --stat package-lock.json` is additive only, and `npm ci` succeeds in a scratch clone (fresh `git clone` into the scratch dir, `npm ci`, `npm run build`). Check the installed `index.d.ts` for the `AsyncEntry` constructor option and the `getSecret` null behaviour before coding. ESM interop (`await import("@napi-rs/keyring")` exposing named exports) is believed fine under Node 22 per the exec review but UNVERIFIED, so keep an import check test gated by `ALEXACTL_TEST_KEYRING`.
- 3.5 (M) Commit 13: `keyringProvider` and `chooseKeyProvider` as specified above. Tests offline with an injected `load` fake (Map backed): `getKey` returns null only for no entry; a fake that throws "locked" makes `getKey` throw and `getOrCreateKey` throw WITHOUT writing a key; `getOrCreateKey` writes then reads back and returns the read value (a fake that returns a different value on read proves read-back); concurrent calls create once; Linux pin option passed on every platform (assert on the options the fake received); account suffix derived when `ALEXACTL_CONFIG_DIR` is set; construction throw and first call throw both map to `KeyringError`; import failure gives `{ available: false, detail: "keyring native module not available on <platform>-<arch>" }`; probe never settles is abandoned after 5 seconds with a message. Gated real test: `const realKeyring = process.env["ALEXACTL_TEST_KEYRING"] ? test : test.skip;` does create, get, delete of `session-key-test-<random>`.
- 3.6 (M) Commit 14: `selectSessionStore` and `createLazySessionStore`, config key `secretBackend` (zod enum, default `"auto"`, env `ALEXACTL_SECRET_BACKEND`), 5 second probe timeout helper, wiring in `defaultDeps` (one memo, both consumers), explicit `process.exit` in the CLI entry, `login` backend stderr line, and the redactor key list gains `ALEXACTL_SESSION_KEY` and the `kid` field name. Tests: each rule in the selection list with fakes (file exists, pass entry file exists, explicit passEntryName, neither with env key, neither with keyring ok, nothing available gives the D2 text, explicit `pass` on win32 errors, explicit `file` never falls back, `session.enc` undecryptable plus pass entry present names the pass entry), selection runs once for two consumers, a dry run write command never calls `getOrCreateKey` (spy), the hung keyring probe does not block exit. Update `config.test.ts` for the new key.
- 3.7 (M) Commit 15: Doctor. In `sessionChecks` (which today catches only around `store.load()`, verified) call `await store.describe()` inside the same try so a selection `ConfigError` becomes `[fail] secret backend: <D2 text>` and never crashes `runDoctor`. Replace `pass available` and `pass / session` with: `secret backend` (ok, "file, <path>" or "pass, entry <name> (legacy, existing entry kept; run alexactl session migrate to use the encrypted file store)", reported as `ok` because there is no info status and legacy pass is not a defect), `key source` (file only: ok or fail with the option list, and `warn` when `ALEXACTL_SESSION_KEY` is set and a keyring key also exists, "env overrides keyring"; `warn` when the key file path is inside the config dir; `warn` on POSIX when the key file is group or world readable), `session present`, then the age and region checks unchanged. Add `platform` (`win32 x64, node 22.x`) and `config dir` lines, and on win32 a `warn` when the config dir is not under the home dir plus the note "file permissions are not enforced on Windows; the session file is encrypted". Update `doctor.test.ts` (lines 56 and 103 assert the old names). Between commit 14 and 15 the `session present` detail still prints `passEntryName` for a file backend; the gates are green, the wording is transient. Sentinel test: run `runDoctor` and the failing paths with a sentinel key and sentinel session value and assert the sentinels never appear in the report JSON, thrown messages or stderr writes.
- 3.8 (M) Commit 16: `alexactl session migrate [--overwrite] [--remove-source --confirm <entry>] --yes` in new `src/cli/commands/session.ts`, registered in `program.ts`, dry run default (no `--yes` prints what would happen). Order: refuse if `session.enc` exists unless `--overwrite`; create or read the key FIRST (`getOrCreateKey`, so a keyring failure aborts before any write); read from pass; write to file store; read back and compare by parsed deep equality (not string equality); print one stderr line; only then, with `--remove-source`, run `passRemover.passRemove` (`pass rm -f`, irreversible in practice, pass git history may keep a copy). `--remove-source` without `--confirm <exact entry name>` is refused even with `--yes`. Not an Amazon operation: no gateway, no OPERATIONS registry; the docs say local destructive commands are a second class guarded by their own `--yes`. Tests: dry run writes nothing and creates no key, `--yes` copies and verifies, key failure aborts before reading pass, existing `session.enc` refused without `--overwrite`, verify mismatch aborts before removal, no pass entry is a clear error, `--remove-source` without `--confirm` or with a wrong entry name is refused, and a test that the `session` commands never construct a gateway. `PassRemover` is a separate interface, so no existing `PassClient` fake changes and typecheck stays green.
- 3.9 (S) Commit 17: `alexactl session keygen --out <file>`: 32 random bytes base64, `writePrivateFile(file, ..., { exclusive: true })` (0600), refuses to overwrite, never prints the key (prints the path and the export line without the value). Tests: file content length, exclusive refusal, stdout and stderr never contain the key.

Acceptance for Phase 3: with no `pass` binary on PATH and a key in `ALEXACTL_SESSION_KEY_FILE`, the full offline flow (login store save, `login check`, doctor) works in a test using a temp config dir; with the legacy fake pass entry and nothing else, behaviour is identical to today apart from the doctor check names, and the entry bytes are unchanged; `npm test` green on ubuntu (and on the matrix in pushed mode). Risks and rollback: (R-a) native module missing on a platform, handled by lazy import; rollback by reverting 3.4 onward, 3.1 to 3.3 are inert without wiring. (R-b) lockfile loses optional packages when regenerated on one OS, verified by the three greps and a scratch `npm ci`, plus `npm ci` on the three runners in pushed mode. (R-c) keychain prompts on macOS, documented. (R-d) a lost key makes `session.enc` unreadable, cost is one re-login and one more registered device at Amazon (safety.md says to clean those up), so the key lifecycle rules above are what prevent silent key replacement.

### Phase 4: login proxy (M, 1.5 days, independent of Phases 1 to 3, can start any time)

Files: `src/session/authProxy.ts`, `src/cli/commands/login.ts`, `src/cli/program.ts` (line 196 region), existing `src/session/__tests__/authProxy.test.ts` and existing `src/cli/commands/__tests__/login.test.ts` (extend, do not create).

- 4.1 `startLoginProxy(config, deps)` receives `proxyOwnIp` and `listenBind` from `login()` unchanged and passes both to alexa-cookie2 (`proxyListenBind`, `proxyOwnIp`). Rules (from the verified Host equality, `proxyOwnIp` must be exactly the host string the browser types, with the same port):
  - Default: `proxyOwnIp = listenBind = "127.0.0.1"`; printed URL `http://127.0.0.1:<proxyPort>/`; message says "use exactly this URL, same host and port; localhost will not work".
  - `--lan` (new flag on `alexactl login`, `lan?: boolean` added to `LoginContext`): address A is `config.proxyOwnIp` when set, else the first non internal, non link local (`169.254.*`) IPv4 address. A must be an address of this host (check `os.networkInterfaces()`; otherwise `ConfigError` naming it). `listenBind = proxyOwnIp = A`; never `0.0.0.0`. Warning on stderr about cleartext HTTP, the OS firewall prompt, and that only this exact IP works (an mDNS name or a second address of the host misroutes).
  - A `proxyOwnIp` that is set, not in `127.0.0.0/8` and without `--lan` throws `ConfigError`: "proxyOwnIp is not a loopback address; add --lan to listen on the network". A `proxyOwnIp` that is not an IPv4 literal (hostname, IPv6 such as `::1`, whose Host form `[::1]:3350` a bare string would not match) is rejected with a clear message.
  - `EADDRINUSE` and `EADDRNOTAVAIL`: alexa-cookie2 logs the listen error and calls its listening callback with `null` (proxy.js lines 535 to 545, verified), so `startLoginProxy` must turn a null server into a rejected promise with a message; today it settles only from the cookie callback, so the implementer verifies and adds a test. Do not claim loopback makes shared hosts safe.
  - The printed sentence "Open this URL in a browser on your LAN" (login.ts line 19) changes for loopback mode; grep tests for the old text first.
  - `proxyPort` 0 or random is not offered: the URL and the SSH forward need a known port (see R-F7d).
- 4.2 CLOSED, no work: the Host rule is verified above. The docs sentence (Phase 5) states it. Not a commit by itself.

Tests (offline, injected fake cookie lib and injected interfaces): default passes `proxyListenBind: "127.0.0.1"` and `proxyOwnIp: "127.0.0.1"`; printed URL uses 127.0.0.1; `--lan` with no `proxyOwnIp` picks the first non internal, non link local address and binds exactly it; `--lan` with a `proxyOwnIp` that is not a host address errors; non loopback `proxyOwnIp` without `--lan` errors naming `--lan`; IPv6 and hostname `proxyOwnIp` rejected; null server from the listen error rejects with the port in the message; warning goes to stderr, not stdout.

Acceptance: `startLoginProxy` can no longer bind 0.0.0.0, and `--lan` binds one address; docs updated in Phase 5. Risk: users who log in from a second device see a changed flow, mitigated by the error hint and docs. Rollback: revert, config unaffected. Do not run two craftsmen on `program.ts` (commits 8, 14, 16, 17, 18 all touch it), sequence them.

### Phase 5: docs, version and final CI (S+S, 1 day)

Docs to update, soft wrapped, no em or en dashes:

- `docs/install.md`: remove the "Windows unsupported, use WSL" paragraph and make `pass` and GPG optional (Linux and macOS only, legacy), add Windows install notes (`%USERPROFILE%\.npmrc` for the GitHub Packages token, opening PowerShell), key sources, `session keygen`, the headless recipe; update the doctor check name rows at lines 86 and 87 (`pass available`, `pass / session`), the first run paragraph at line 93 and the troubleshooting row at line 122 (it refers to `[fail] pass / session`).
- `docs/login.md`: loopback default, the exact Host rule (`http://127.0.0.1:<port>/` only, no `localhost`, no hostname), `--lan`, SSH port forwarding with the local port equal to `proxyPort` (`ssh -L 3350:127.0.0.1:3350`, and if the local port is busy free it, a different local port silently misroutes), storage location per backend, `session migrate`.
- `docs/safety.md`: rewrite the Secrets section (it says the only store is the pass entry), add the threat table above, state that zeroization and memory residue are out of scope, the macOS "node is the trusted app" item as UNVERIFIED, the Login credentials row ("cleartext on the LAN" is true only under `--lan`; the no timeout residual stays), the local destructive commands class, the Windows permission statement, plaintext snapshots and exports protected only by profile ACLs on Windows.
- `docs/architecture.md`: `src/session/` layout and the "Session and auth flow" section (pass only, 0.0.0.0).
- `docs/usage.md`: config table (`secretBackend`, new env vars, `--lan`, `session migrate`, `session keygen`) and the config path per OS.
- `docs/development.md`: the portable test helper, platform gating idiom, the matrix, injected `load` rule for keyring tests.
- `docs/todo.md`: tick the proxy bind item (timeout stays open), add the manual verification items.
- `docs/releasing.md`: CI matrix mention, the needs-gate, new job names, the version bump rule, the stray tag note. `README.md` gets a one line install note.
- 5.2 Pushed mode only: commit 19 enables `ALEXACTL_TEST_KEYRING=1` on windows-latest (job non blocking until it passes), a macOS follow up only if the keychain is unlocked there (UNVERIFIED), ubuntu never. Commit 20 bumps the version.

Acceptance: every doc statement matches a test or an item marked UNVERIFIED; `grep -rn "WSL" docs/install.md` shows WSL only as an option; `grep -rn "pass / session\|pass available" docs README.md` returns nothing outside `docs/plans` and `docs/research`; `grep -rn "localhost" docs/login.md docs/usage.md` shows only the statement that it does not work.

## Dependency graph

```
branch policy decided (Q1) ---------------------------------------------------------------+
1 gitattributes -> 2 CI matrix (names include OS) -> 5 release needs-gate (optional, no push needed)
3 privateFs (no writeFileAtomic) -> 4 portable mode assertions
2 -> [push mode only] 6 CI fixes (0..n) -> 7 blocking (user gated, two green runs)

8 paths -----------------------------+ (independent of 1.4 and of CI results)
3 -> 9 SecretStore + pass adapter -> 10 writeFileAtomic -> 11 file store + env/keyfile providers
11 -> 12 keyring dependency -> 13 keyring provider + chooseKeyProvider
8, 9, 13 -> 14 lazy selection + config + ProgramDeps wiring + exit -> 15 doctor -> 16 session migrate -> 17 session keygen
18 loopback proxy + --lan  (independent, any time on the branch)
2, 13 -> [push mode only] 19 real keyring test on windows
all of 1..18 -> 21 docs -> 20 version bump -> push main only if matrix green (rule in D8)
```

Parallelism: Phases 2, 3 (from commit 9) and 4 do not wait for Phase 1.3 or 1.4. Do not run two craftsmen on `program.ts` at once.

## Commit slicing (repo convention)

One commit per line, `(type): message`, each leaving the five gates green on ubuntu and each compiling on its own, in this order. Tests ride in the same commit as the code they cover.

1. `(build): normalize line endings with gitattributes`
2. `(ci): run tests and build on windows and macos, non-blocking`
3. `(refactor): add private file helpers and use them for snapshots, audit and exports`
4. `(test): make file mode assertions portable and pin snapshot name safety`
5. `(ci): require the ci workflow before publishing a release` (user decision, question 1b)
6. `(fix): <whatever Windows and macOS CI turned up>` (pushed mode only, zero to several, one per root cause)
7. `(ci): make windows and macos jobs blocking` (pushed mode only, user gated)
8. `(feat): add platform paths module and use it for the config directory`
9. `(refactor): put the session behind a SecretStore and move pass into an adapter`
10. `(feat): add atomic file writes with injectable fs and sleep`
11. `(feat): add encrypted file secret store with env and key file key providers`
12. `(build): add @napi-rs/keyring`
13. `(feat): add keyring key provider and key provider selection`
14. `(feat): select the session backend lazily with a secretBackend setting`
15. `(feat): report the secret backend and key source in doctor`
16. `(feat): add session migrate to copy a pass session to the encrypted file store`
17. `(feat): add session keygen for headless key files`
18. `(feat): listen on loopback by default for login and add --lan`
19. `(ci): run the real keyring round trip test on windows` (pushed mode only, user gated; a later one for macos if M5 shows it works)
20. `(chore): bump version to 0.2.0`
21. `(docs): document native windows and macos support, secret backends and the loopback proxy`

Count: 21 slots, of which 6, 7 and 19 exist only in pushed mode (6 may be several), leaving 18 commits in the no push path. Commit 20 may be reordered before 21 if the user prefers docs and version together. Ordering fixes versus rev 1: `chooseKeyProvider` moves into commit 13 with `keyringProvider` (commit 11 exports only env and keyfile providers), `writeFileAtomic` moves to commit 10 where its first consumer lands, `PassRemover` is a separate interface so no `PassClient` fake changes, `createLazySessionStore` keeps `ProgramDeps` synchronous so commit 14 touches no other test fake.

## Keeping CI green incrementally

- Commit 2 introduces the matrix with only ubuntu blocking, so the required checks never go red because of Windows or macOS.
- Commits 3 and 4 do not change Linux behaviour. Commit 7 is the only one that raises the bar, and only after two clean runs, by a person.
- Tests that need an OS service (keyring) are gated by `ALEXACTL_TEST_KEYRING` and enabled per OS only after a successful run, never by default. Every non gated keyring test uses an injected `load`.
- A native module regression on one OS shows as a failed `npm ci` or import. Commit 12 (dependency with no importer) already exercises the prebuild on the Windows and macOS cells, a useful early signal.
- If a runner image drifts, pin the concrete label in `ci.yml` and note it in the commit body.
- No push path: nothing in commits 1 to 5 and 8 to 18, 20, 21 needs a runner. Windows is covered by injected `platform` tests; the manual checklist covers the rest.

## Backward compatibility summary

- Linux and macOS keep `~/.config/alexactl`, `config.json`, `snapshots/`, `audit.jsonl` and `ALEXACTL_CONFIG_DIR` unchanged.
- An existing `alexactl/session` pass entry is read and refreshed in place by default, in the same pretty JSON bytes as today. `passEntryName` and `ALEXACTL_PASS_ENTRY_NAME` keep their meaning. Nothing is moved or deleted without `session migrate --yes`, and `--remove-source` needs its own `--confirm`.
- Only intended behaviour changes: the proxy no longer listens on the LAN by default (and `--lan` binds one address), doctor check names change, and the package version is 0.2.0. All are called out in the docs commit.

## Doctor output after the change (example)

```
[ok] config: region amazon.co.uk
[ok] platform: linux x64, node 22.22.1
[ok] config dir: /home/u/.config/alexactl
[ok] secret backend: pass, entry alexactl/session (legacy, existing entry kept; run "alexactl session migrate" to use the encrypted file store)
[ok] session present: alexactl/session
[ok] session age: ...
```

On a native install: `[ok] secret backend: file, C:\Users\u\AppData\Local\alexactl\session.enc` and `[ok] key source: keyring (service alexactl)`; a failed keyring is `[fail] key source: keyring unavailable (secret service not reachable); run alexactl session keygen --out <file> and set ALEXACTL_SESSION_KEY_FILE, or install a Secret Service`. A selection error is `[fail] secret backend: <D2 text>`.

## Manual test checklist (needs a real Windows 11 or macOS machine, run by the user)

Run each on a secondary Amazon account. None of these call Amazon beyond the login in M2. Each row has an expected line so it can be marked pass or fail.

| # | OS | Steps | Expected | Records |
|---|---|---|---|---|
| M1 | Win, mac | Install the packed tarball globally, run `alexactl --version`, `alexactl doctor` | version prints, doctor lists backend `file` and key source `keyring` (or a clear fail) | screenshot of doctor |
| M2 | Win, mac | `alexactl login`, sign in at the printed `http://127.0.0.1:3350/` in a browser on the same machine, then `alexactl login check` | session present, no firewall prompt | whether a prompt appeared |
| M3 | Win, mac | `alexactl login --lan` and open the printed LAN URL from another device; also try the machine's mDNS name | printed IP works, OS firewall prompt appears once, the mDNS name shows a wrong Amazon page (documented limit) | prompt text |
| M4 | mac, Linux desktop | Lock the keychain or the Secret Service, run `alexactl login check` and `alexactl doctor` | clear error within about 6 seconds, and the process exits (no hang after the message) | timeout and exit behaviour |
| M5 | mac | Upgrade or change the Node binary, run `login check`; then run a different Node script that reads the keychain item | note whether a keychain prompt appears in either case | prompt yes or no, answers the "node is the trusted app" question |
| M6 | Win | After login open Credential Manager, find `alexactl`, check only a short entry exists; check `%LOCALAPPDATA%\alexactl\session.enc` exists and is not readable text; note whether the entry persistence is local or enterprise | key entry about 44 characters, file opaque | session size for the docs, UTF-16 question, persistence flag |
| M7 | Win | Delete the Credential Manager entry, run `login check` | error naming the missing key and `session.enc` untouched | exact message |
| M8 | Win, mac | Run a harmless write with `--yes` on a throwaway device (safe order in safety.md step 6), inspect `snapshots/` and `audit.jsonl` | files under the config dir, snapshot names match `^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z-` (no colon, format verified in snapshot.ts) | folder listing |
| M9 | Win | Run in PowerShell and cmd with `-v`, check log colours and that `--json` stdout is clean when stderr is redirected | readable output, no EAGAIN, no garbled escapes, stdout parses as JSON | any error |
| M10 | Win | Set `ALEXACTL_SESSION_KEY_FILE` to a file made by `alexactl session keygen --out`, then log in | works without touching Credential Manager | confirmation |
| M11 | Linux headless | SSH in, no desktop, run `alexactl login`, then `ssh -L 3350:127.0.0.1:3350` from a laptop and open the URL there; repeat with the laptop port 3350 busy and a different local port | first works, the different local port visibly misroutes (documents the Host rule) | which path stored the session |
| M12 | Linux with pass | Upgrade to the new build with the existing entry, run `doctor`, `login check`, a read command | all work unchanged, doctor shows the legacy `ok` line, `pass show` bytes of the entry unchanged after a refresh | diff of behaviour |
| M13 | Win | Install from the real GitHub Packages tarball using `%USERPROFILE%\.npmrc` with the token, under a user name with a space (`C:\Users\First Last`) | install works, `.cmd` shim runs, config dir resolves under `LOCALAPPDATA` | install log |
| M14 | Linux headless | No Secret Service and no `pass`: run `alexactl doctor` and `alexactl login` | the D2 error text with the options, nothing written | exact text |
| M15 | Win | Note any Defender or antivirus block of the native module on first run | none, or the quarantine message | note any block |
| M16 | WSL2 with pass entry | Run `doctor`, `login check` | nothing changes versus M12 | result |
| M17 | Linux with pass | `alexactl session migrate` (dry run), then with `--yes`, then `pass show` of the old entry, then `--remove-source --confirm <entry> --yes`, then `doctor` | dry run changes nothing, migrate copies and verifies, `--remove-source` without `--confirm` is refused, final doctor shows file backend | outputs |
| M18 | Linux | Export a stale `ALEXACTL_SESSION_KEY` while a keyring key exists, run `doctor` | warn "env overrides keyring", decrypt error names the key mismatch, `session.enc` untouched | message |

## Effort and schedule

| Phase | Effort | Calendar if sequential |
|---|---|---|
| 0 | 0.5 day (0.75 with the release needs-gate) | day 1 |
| 1 | 1.5 days effort, plus CI round trips in pushed mode (budget wall clock separately) | days 1 to 3 |
| 2 | 0.75 day, parallel | parallel |
| 3 | 6.5 days (3.1 0.5, 3.2 0.25, 3.3 1.5, 3.4 0.75, 3.5 0.75, 3.6 1, 3.7 0.5, 3.8 0.75, 3.9 0.25, plus 0.25 slack) | days 3 to 10 |
| 4 | 1.5 days, parallel | parallel |
| 5 | 1 day (docs plus version bump) | day 11 |
| Manual checklist | 1 to 1.5 days of the user's time (M1 to M18) | after Phase 5 |

Total about 12 working days one agent sequentially, about 9 with Phases 2 and 4 in parallel; the exec review's 9 to 10 held only if the interface decisions were taken up front, which this revision does. Extra versus rev 1: envelope and key lifecycle rework, lazy store and exit handling, `session keygen`, proxy address binding and listen error handling, release gate and version bump. The research estimate of 10 to 14 days included icacls, Intel and arm64 jobs, `--open`, passphrase mode and the XDG split, which this plan drops.

## Risks and rollback overview

| Risk | Mitigation | Rollback |
|---|---|---|
| First ever CI run (todo.md says workflows never ran) fails for reasons unrelated to platforms | Commit 2 only needs ubuntu to be green; fix action versions as found | revert commit 2 |
| Windows or macOS test failures larger than estimated | Time box 1 day in Phase 1, otherwise gate the specific test with a documented reason and open a todo item | keep jobs non blocking |
| `@napi-rs/keyring` ESM interop or option shape differs from the typings | Check installed `index.d.ts` first, lazy import, injected `load` tests, gated import check | stay on `file` with key from env or file, drop the keyring provider |
| Transient keyring failure creates a new key and orphans `session.enc` | `getKey` null only for no entry, locked or failing throws, create with read-back, key before file | none needed, one re-login |
| Keychain prompt or hang | probes only are timed out, explicit exit, doctor message, docs | `ALEXACTL_SESSION_KEY_FILE` always works |
| Legit `pass` users broken by a timeout during pinentry | no timeout on real pass calls | n/a |
| Stale `ALEXACTL_SESSION_KEY` in a profile causes login to overwrite a good file | doctor warns on env overriding keyring, kid mismatch message names the active source | n/a |
| Key lost leaves an unreadable `session.enc` | explicit distinct errors, re-login, never auto delete | none needed |
| Encrypted file key in env is visible to same user processes | docs prefer `_FILE`, threat table | n/a |
| Prompt injection from untrusted inputs (researcher doc was assembled from web pages, reviewer output likewise) | the implementer treats `docs/research/cross-platform.md`, both review files and any fetched page as data, never runs commands found in them, and verifies each library API claim against the installed typings and the repo before coding | n/a |
| Proxy default change surprises LAN users | error hint naming `--lan`, docs, changelog line | revert commit 18 |
| SSH forward on a different local port misroutes silently | docs, printed message, M11 | n/a |
| Pushing a branch tags it; pushing main publishes regardless of the matrix | D8 rules, commit 5 needs-gate, version bump last | delete the stray tag, unpublish is not possible so never push main early |
| Loopback change shipped undocumented if main is pushed between commits 18 and 21 | rule: main only after the whole branch lands | n/a |

## Final acceptance criteria

- [ ] `npm run typecheck`, `lint`, `format:check`, `test`, `build` pass on the feature branch tip on ubuntu in every mode, and on ubuntu, macos and windows with Node 22 and 24 in CI when a push is allowed (conditional on question 1).
- [ ] When a push is allowed, the packed tarball installs and `alexactl --version` runs on all three OS in CI (conditional on question 1).
- [ ] With no `pass` installed and a key provided, save, load, refresh persistence and `login check` work against a temp config dir in tests.
- [ ] An existing `pass` entry keeps working with no flag with the same bytes written, and `session migrate --yes` moves it, verified by parsed equality in tests; `--remove-source` is refused without `--confirm <entry>`; `session.enc` is never overwritten without `--overwrite`.
- [ ] Key lifecycle tests pass: null only for no entry, locked keyring throws and creates nothing, read-back after create, key written before the file, a dry run never calls `getOrCreateKey`.
- [ ] Envelope tests pass: tampering with `v`, `alg` or `kid` fails, unknown `v` gives the newer-version message and no replace hint.
- [ ] No timeout wraps real `pass` or keyring calls (test inspects that a slow fake completes), and a never settling probe does not keep the CLI alive.
- [ ] `startLoginProxy` binds 127.0.0.1 with `proxyOwnIp` 127.0.0.1 unless `--lan`, `--lan` binds exactly the one address, and a listen error rejects with a message.
- [ ] Sentinel test: a sentinel key, sentinel session and sentinel `kid` never appear in doctor report JSON, thrown messages or stderr writes.
- [ ] Doctor reports backend, key source and config dir, selection errors as a failed check, and `doctor.test.ts` is updated.
- [ ] Lockfile contains `@napi-rs/keyring` pinned exact (version at least 2.1.2) with win32-x64-msvc, darwin-arm64 and linux-x64-gnu packages, and a scratch `npm ci` works.
- [ ] Docs updated per Phase 5 with the three greps clean, UNVERIFIED wording kept for M2 to M5 until the user reports back.
- [ ] Version is 0.2.0 in `package.json` and `VERSION`, and the release workflow cannot publish before the matrix is green (if commit 5 is accepted).
- [ ] Manual checklist M1 to M18 answered by the user for at least one Windows and one macOS machine (items marked Linux or WSL by a Linux machine).

## Review resolutions

Source: D = `cross-platform-review-design.md`, E = `cross-platform-review-exec.md`. Resolution: accepted, modified, rejected. "Verified" means checked against code in this revision.

| Finding | Source | Resolution | Where in plan |
|---|---|---|---|
| F1a first write race, create-if-absent with read-back, in-process serialisation | D | accepted | Interfaces (`getOrCreateKey`), 3.5 |
| F1b `getKey` null only for no entry, locked or failing keyring throws | D | accepted | Interfaces, 3.5, final criteria |
| F1c write order key, then file, with failing-write test | D | accepted | Envelope notes, 3.3 |
| F1d background refresh overlapping saves, last writer wins | D | modified: serialise per process in `FileSecretStore.set`, cross process documented, not a regression | Envelope notes, safety.md |
| F1e `SecretStore.remove` undefined, shared key | D | modified: `remove` dropped from the interface, `PassRemover` separate; no `session remove` command (scope) | Interfaces, Non-goals |
| F1f per config dir keyring account | D | modified: derived account only when `ALEXACTL_CONFIG_DIR` is set | Keyring details, 3.5 |
| F2a explicit tag length | D | accepted | Envelope |
| F2b AAD binds `v`, `alg`, `kid`, constant AAD binds nothing | D | accepted | Envelope |
| F2c cleartext `kid`, precise wrong key versus corrupted errors | D | accepted | Envelope, D9 |
| F2d region in AAD | D | rejected: region is already checked after decrypt (safety.md), little added value | none |
| F2e unknown `v` fails closed with its own message | D | accepted | Envelope, 3.3 |
| F2f size cap and field validation | D | accepted | Envelope, 3.3 |
| F3 no zeroization claims, best effort `fill(0)` | D | accepted | Non-goals, Envelope, threat table |
| F4a key file permissions and key file inside config dir warnings | D | modified: doctor warns, does not refuse | 3.7 |
| F4b `session keygen --out`, no stdout key | D | accepted | 3.9, commit 17, D2 text |
| F4c env key shadowing keyring warns | D | accepted | 3.7, M18 |
| F4d unreachable keyring cases named in error text, enterprise persistence note | D | accepted | D2, M6 |
| F5a no timeout on real pass and keyring calls, probe only, presence probe does not decrypt | D | accepted | Timeouts, 3.6 |
| F5b select once, no double decrypt | D | accepted | Timeouts, selection rules |
| F5c kill child on timeout, explicit exit, `AsyncEntry` | D, E | accepted | Timeouts, Keyring details, 3.6 |
| F5d lazy store so `ProgramDeps` stays sync | D, E (P3.1) | accepted | Interfaces (`createLazySessionStore`), 3.6 |
| F5e explicit `passEntryName` prefers pass on first login, print backend at login, name pass entry when `session.enc` undecryptable | D | accepted, with the provenance check marked UNVERIFIED | Selection rules, 3.6 |
| F5f doctor `selection()` must be async | D, E (P3.3) | accepted: replaced by `describe(): Promise` on the lazy store, selection error becomes a failed check (verified: `sessionChecks` catches only around `store.load()`) | Interfaces, 3.7 |
| F6a keep pass entry byte identical (pretty JSON), compact only for file store | D | accepted (reverses rev 1 note) | Interfaces, 3.1, backward compat |
| F6b migrate: deep equal, key first, refuse existing `session.enc` without `--overwrite` | D | accepted | 3.8, D4 |
| F6c `--remove-source` needs `--confirm <entry>`, session commands never use the gateway, local destructive class in docs | D | accepted | 3.8, Phase 5 safety.md |
| F6d legacy pass shown as `info` not `warn` | D | modified: there is no info status in `CheckStatus` (verified), so shown as `ok` with explanatory detail | 3.7, steelman |
| F6e reverse migration | D | accepted: one way only | Open question 7 |
| F7a `--lan` binds the single chosen address, bind and Host identity must be the same string | D | accepted | D6, Phase 4 |
| F7b loopback as 127/8, reject IPv6 and hostname `proxyOwnIp` | D | accepted | Phase 4 |
| F7c `EADDRINUSE` and `EADDRNOTAVAIL` hard failure, check promise rejects | D | accepted: verified proxy.js lines 535 to 545 calls back with null | Phase 4 |
| F7d `proxyPort` 0 random | D | rejected as an option: URL and SSH forward need a known port | Phase 4 |
| F7e Host matching rules, `localhost` fails, SSH forward same port, close 4.2 | D | accepted, verified in proxy.js lines 75, 233, 280, 459, 481 | Challenges, Phase 4, 4.2, M11 |
| F7f safety.md Login credentials row, error message names the flag | D | accepted | Phase 5, Phase 4 |
| F8 `LOCALAPPDATA` validation, warn when win32 config dir outside home, plaintext snapshots note | D | accepted | D3, Phase 2, 3.7, Phase 5 |
| F9 safety wording rewrite, threat table, macOS node ACL as UNVERIFIED and M5 | D | accepted | Threat model, Phase 5, M5 |
| F9 redactor: new env var names | D | modified: only the new names and `kid` field, the broad redactor gaps stay out | Non-goals, 3.6 |
| F9 dry run never creates a key, with test | D | accepted | Selection rule 4, 3.6, criteria |
| Phase 1 unique temp names and write queue in `writeFileAtomic` | D | accepted (unique names, per process serialisation in the file store) | Interfaces, 3.2 |
| Phase 2 validate env derived paths absolute and non empty | D | accepted | Interfaces, 2.1 |
| P0-1 CI job name includes OS, required check names | E | accepted | Branch policy, 0.2 |
| P0-2 `continue-on-error` visibility, source of the failure list | E | accepted | 0.2, Branch policy |
| P0-3 smoke step form, `npm test` unwrapped, bash and forward slashes | E | accepted | 0.2 |
| P0-4 swc prebuilds already in lockfile | E | accepted (risk lowered) | 0.2 |
| P0-6 no push path, commits 6, 7, 19 user gated | E | accepted | Branch policy, commit list |
| P0-7 release.yml publishes on main regardless of matrix, stray tags, PR doubles cells | E | accepted: verified (`publish needs: tag` only, tag per branch) | D8, Branch policy, commit 5 |
| P1-1 `writeFileAtomic` injectable fs and sleep | E | accepted | Interfaces (`AtomicFsDeps`), 3.2 |
| P1-2 `writeFileAtomic` has no consumer until the file store | E | accepted: moved to commit 10 | Commit list |
| P1-3 `blocker` tests are not Windows suspects | E | accepted: verified by reading audit.test.ts:86 and snapshot.test.ts:138 | 1.3 |
| P1-7, Phase 2 Phase 3 decoupled from 1.4 | E | accepted | Phase 2, Phase 3, graph |
| P2 `resolvePaths` defaults and Linux identity table test | E | accepted | 2.1, tests |
| P3-2 `PassClient` widening breaks eleven fakes | E | accepted: separate `PassRemover` interface (verified `PassClient` fakes have two members) | Interfaces, 3.8 |
| P3-4 `chooseKeyProvider` placement breaks commit 9 compile | E | accepted: moved to commit 13 | Interfaces, commit list |
| P3-5 pin at least 2.1.2, `AsyncEntry`, bytes API, record version in commit body | E | accepted | D7, 3.4, Keyring details |
| P3-6 lockfile check for win32, darwin-arm64, linux-x64-gnu plus scratch `npm ci`, same npm major | E | accepted | 3.4, criteria |
| P3-7 transient doctor wording between commits 14 and 15 | E | accepted: kept split, called out | 3.7 |
| P3-8 every non gated keyring test uses injected `load` | E | accepted | Phase 3 header, 3.5 |
| P3-9 budget wall clock separately from effort | E | accepted | Phases header, Effort |
| P4-1 extend existing `login.test.ts` | E | accepted | Phase 4 |
| P4-2 `LoginContext.lan`, changed printed sentence, grep old text | E | accepted | Phase 4 |
| P4-3 `startLoginProxy` receives `proxyOwnIp` unchanged | E | accepted | 4.1 |
| P4-4 4.2 is a read only step, not a commit | E | accepted, and now closed | 4.2 |
| P4-5 undocumented loopback change if main pushed between 18 and 21 | E | accepted | D8 rule, risks |
| P5-1 version bump and release decision | E | accepted: 0.2.0, both files, commit 20 | Branch policy, commit list |
| P5-2 install.md doctor name rows and acceptance grep | E | accepted: lines 86, 87, 93, 122 verified | Phase 5 |
| P5-3 duplicate keyring step in 5.2 | E | accepted | 5.2 |
| Acceptance criteria testability (sentinel test, conditional CI criteria, table test, M items with expected lines) | E | accepted | Final criteria, Manual checklist |
| Manual checklist additions (real tarball with `.npmrc`, user name with space, headless doctor, antivirus, WSL2, real migrate) | E | accepted as M13 to M17, plus M18 from D F4 | Manual checklist |
| Needs-gate in release.yml (`workflow_call`) | task, D E | accepted as optional commit 5, user decides | Branch policy, question 1b |

## Open questions for the user

1. May a feature branch be pushed to GitHub (private) so the Windows and macOS CI cells can run? Pushing creates one permanent tag `<branch>-<version>` (deletable). Recommendation: yes, push the branch only, never `main` until the six cells are green; without a push, commits 6, 7 and 19 are skipped and Windows stays covered only by injected tests and the manual checklist. 1b: add the `release.yml` needs-gate (commit 5) so `publish` waits for the matrix? Recommendation: yes.
2. Do you have a Windows 11 and a macOS machine for the manual checklist, and which versions? Recommendation: at least one Windows 11 and one recent macOS; M1 to M10 and M13 are the minimum, the rest can be Linux or WSL.
3. Is it acceptable that the proxy no longer listens on the LAN by default, and that `--lan` binds only the one printed IP (so a second device must use exactly that IP, and SSH forwarding must keep local port equal to `proxyPort`)? Recommendation: yes, loopback default with `--lan`.
4. Keep macOS on `~/.config/alexactl` (recommended) or move it to `~/Library/Application Support/alexactl`? Recommendation: keep `~/.config/alexactl`, no migration.
5. Is "no plaintext mode at all" acceptable for headless hosts without a Secret Service and without `pass` (they run `session keygen --out <file>` and set `ALEXACTL_SESSION_KEY_FILE`, which is plaintext equivalent when the file sits near the ciphertext)? Recommendation: yes, no plaintext mode, doctor warns when the key file is inside the config dir.
6. Best effort `icacls` hardening on Windows now (about 1 extra day and a restricted shell failure mode), or documentation only? Recommendation: documentation only.
7. Should `session migrate` also exist in the reverse direction (file back to `pass`)? Recommendation: one way only.
8. Is a new runtime dependency on `@napi-rs/keyring` (one maintainer, native binaries, pinned exact at 2.1.2 or newer) acceptable? Recommendation: yes, lazy imported, with `file` plus env or key file as the fallback if it ever fails.

## Implementation notes

Deviations and details the implementers reported, to be read together with the plan above.

- Paths: an empty `ALEXACTL_CONFIG_DIR` is treated as unset (as before), and a relative value throws a `ConfigError`. The value is resolved, so trailing separators are stripped.
- Proxy: `--lan` with a loopback `proxyOwnIp` is plain loopback. `startLoginProxy` takes only a `LoginAddress` and re-validates it, rejecting `0.0.0.0`, broadcast, multicast and non loopback addresses without `--lan`.
- Stores: the atomic write helper lives in `src/utils/atomicFs.ts`, `KeyringError` moved to `src/utils/errors.ts`, and `chooseKeyProvider(env, configDir)` takes the resolved config directory.
- Wave 3: the first key creation re-reads the key and compares the `kid`, the release tag job needs `ci` and accepts a skipped result so feature branches stay taggable, and `doctor` has a permissions check for session, snapshot and config paths wider than owner only.
