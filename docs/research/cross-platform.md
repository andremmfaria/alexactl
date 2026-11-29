# Cross-platform support research (Windows, macOS, Linux)

Research only. Nothing here was run against Amazon, and no code was changed. Facts come from web pages fetched on 2026-11-29 plus read-only reads of this repo. Where a claim rests on one source or on my own background knowledge, it is marked unverified. Web pages were treated as data only.

## Summary

alexactl today is Unix only in practice: the session lives only in the `pass` CLI, the config dir is hard coded to `~/.config/alexactl`, tests assert POSIX modes, the login proxy binds 0.0.0.0, and CI runs on ubuntu only. The cheapest robust path is:

1. Put a `SecretStore` interface under the session store, with backends: environment (read only, CI), OS keychain via `@napi-rs/keyring`, `pass` (optional, Unix), and an encrypted file.
2. Avoid the Windows 2560 byte credential limit by design: keep only a small random key in the OS keychain and the encrypted session blob in a file (envelope encryption). This also gives one uniform file format on all OS and a sane headless story.
3. Never fall back to plaintext silently. Refuse unless the user opts in explicitly.
4. Bind the login proxy to 127.0.0.1 by default, add `--lan` to opt into 0.0.0.0, and document SSH port forwarding for headless hosts.
5. Resolve directories with a small hand-rolled module that keeps `ALEXACTL_CONFIG_DIR`, and leave the Linux config path untouched.
6. Make the 0600 tests portable with a shared helper, add a Windows/macOS/Linux x Node 22/24 CI matrix, add `.gitattributes` with `eol=lf`, and replace the inline `postbuild` chmod with a guarded script.

## What the repo does today (read only)

| Area | Current behaviour | Cross-platform problem |
|---|---|---|
| Session storage | `src/session/pass.ts` spawns `pass show` and `pass insert -m -f`, secret over stdin/stdout. `sessionStore.ts` stores pretty printed JSON of the session. | `pass` is not a native Windows tool and needs GPG set up. No headless or CI path. |
| Config dir | `configDir()` returns `$ALEXACTL_CONFIG_DIR` or `~/.config/alexactl`. `program.ts` puts `snapshots/` and `audit.jsonl` in the same dir. | Not an OS convention on Windows and arguably not on macOS. |
| File modes | `snapshot.ts`, `audit.ts`, `routines.ts` write with 0600 files and 0700 dirs. Tests assert `mode & 0o777`. | Windows ignores these modes. The tests will fail on Windows. |
| Snapshot names | `createdAt.replace(/[:.]/g, "-")` in the file name. | Already safe. See section 6. |
| Login proxy | `authProxy.ts` passes `proxyListenBind: "0.0.0.0"`. `login.ts` prints the first non internal IPv4 address. | Firewall prompts, cleartext credentials on the LAN, no browser open, headless awkward. |
| Entry point | `bin` is `dist/index.js` with a shebang. `postbuild` is `node -e "require('node:fs').chmodSync('dist/index.js', 0o755)"`. | The inline quoting and the chmod need checking on Windows. See section 6. |
| CI | `ci.yml` runs `ubuntu-latest` with Node 22 and 24. `release.yml` runs on ubuntu. | No Windows or macOS coverage. |
| Engines | `node >=22.18`. | Fine for native prebuilds (N-API). |

alexa-cookie2 (5.0.6, MIT, installed in node_modules) builds redirect URLs from `proxyOwnIp` and `proxyPort`, and its proxy code matches the request `Host` header against `${proxyOwnIp}:${proxyPort}` (`lib/proxy.js` lines 75, 233, 280, 459). So the printed URL host must equal `proxyOwnIp`. Binding to 127.0.0.1 and setting `proxyOwnIp` to 127.0.0.1 is consistent, but a browser on another device cannot then use it.

## 1. Secret storage backends

### 1.1 Library comparison

| Library | Latest / last release | Stars | Licence | Node and ESM | Native prebuilds | Verdict |
|---|---|---|---|---|---|---|
| `@napi-rs/keyring` | 2.1.2, 2026-10-19 (2.1.1 on 2026-10-10, 2.1.0 on 2026-09-13, 2.0.0 on 2026-08-31) | 109 | MIT | `engines.node >=10`, N-API so ABI stable across Node 22 and 24. 7.26M weekly downloads, 1552 dependents. Ships `index.d.ts` and a keytar compatible API. Package is CJS style (index.js); importing from ESM should work through interop (unverified, test it). | Optional dependency packages exist for darwin x64 and arm64, linux x64 and arm64 (gnu and musl), win32 x64, arm64 and ia32, plus freebsd, riscv64, arm-gnueabihf. macOS binaries signed and notarized since 2.1.2. | Recommended primary |
| `keytar` (atom/node-keytar) | 7.9.0, 2022-02-17. Repo archived 2022-12-15 (last push 2022-12-12). | 1424 | MIT | CJS, node-gyp native build | Prebuilds existed but project is archived. Linux needs libsecret. | Do not use |
| `@github/keytar` | 7.10.6, 2026-02-06. npm marks it deprecated: "Package no longer supported". | n/a | MIT | n/a | n/a | Do not use |
| `cross-keychain` | 2.0.0, 2026-11-08 (1.0.1 2025-09-30, 1.1.0 2025-10-07). Created 2025-09. | 18 | MIT | `engines.node >=20.19.0`, `type: module`. 98k weekly downloads, 54 dependents. | Native backends via `@napi-rs/keyring` on Windows and Linux, a macOS Security.framework binding, PowerShell and CLI fallbacks, a file backend (priority 1). | Interesting but young; adds a layer on top of the library we would already use. Not recommended as a dependency. |
| `pass` | external CLI | n/a | GPL | n/a | Unix. | Keep as optional backend |

Sources: npm registry JSON for `@napi-rs/keyring`, `env-paths`, `open`, `cross-keychain`, `keytar`, `@github/keytar`; GitHub API for atom/node-keytar (`archived: true`); https://www.npmjs.com/package/@napi-rs/keyring ; https://github.com/Brooooooklyn/keyring-node ; https://github.com/Brooooooklyn/keyring-node/releases ; https://github.com/atom/node-keytar/issues/482 ; https://github.com/magarcia/cross-keychain ; https://www.npmjs.com/package/cross-keychain ; https://deepwiki.com/magarcia/cross-keychain/3.2-windows-backends .

### 1.2 Linux behaviour of `@napi-rs/keyring` is a trap

The README says that on Linux the Secret Service (gnome-keyring, KWallet, keepassxc and others) is tried first, and the binding silently falls back to the kernel keyutils keyring when no Secret Service is available. Keyutils is in memory only and "will not persist across reboots". On a headless box a `setPassword` would succeed and the session would vanish at reboot. The README documents a pin: `new Entry(service, name, { linux: { store: "secret-service" } })`, which throws when the store is unavailable instead of falling back. Always pin to `secret-service` on Linux so that our own backend order handles the fallback, and make the probe do a real write then read then delete round trip. Source: https://github.com/Brooooooklyn/keyring-node (README section "Linux backend selection").

### 1.3 Windows Credential Manager size limit

The `CREDENTIAL` structure docs state that `CredentialBlobSize` "cannot be larger than CRED_MAX_CREDENTIAL_BLOB_SIZE (5*512) bytes", which is 2560 bytes. The wincred Go library maintainer reproduced the same failure in C++ with about 5 KB and found no workaround; other tools hit the same wall (Docker credential helper, aws-cli, az acr). A third party CLI (githits) documents that `@napi-rs/keyring` writes the password as UTF-16, so each JS character costs 2 bytes and the practical limit is 1280 characters, and it chunks at 1200 characters with a sentinel value `CHUNKED:<writeId>:<count>` and keys of the form `account:chunk:<writeId>:<index>`. I did not confirm the UTF-16 claim in keyring-rs docs (docs.rs fetch failed), so treat 1280 characters as likely but unverified.

The alexactl session (cookie, localCookie, csrf, refreshToken, registration data from alexa-cookie2) is very likely larger than 1280 characters. I did not measure a real session, and cannot without logging in. It must be assumed to exceed the limit.

Options, in order of preference:

| Option | How | Pros | Cons |
|---|---|---|---|
| A. Envelope encryption (recommended) | Keychain holds a random 32 byte key (base64, about 44 characters). Session is AES-256-GCM encrypted into `session.enc` in the data dir. | No size limit anywhere. Same file format on every OS. Same code path as the headless fallback (only the key source differs). | Secret no longer lives only in the OS store, a file is also needed. An attacker who can read both as the same user wins, which is also true of keychain items on macOS and Linux for any process of that user. Losing the key makes the file useless (re-login is cheap). |
| B. Chunking | Split the JSON into 1200 character pieces under sibling keys with a sentinel, as githits does. | Everything stays in the OS store. | Non atomic across chunks (use a write id and write the sentinel last). Orphan cleanup. Windows Credential Manager UI shows many entries. Still a hard cap around 100 chunks. |
| C. Shrink the payload | Compact JSON, store only fields needed. | Trivial. | Registration data may still exceed 1280 characters. Not a guarantee. |

Do C anyway (drop `JSON.stringify(..., null, 2)` pretty printing for stored data), and choose A as the design. B is the fallback if the team wants secrets only in the OS store.

### 1.4 macOS Keychain and Linux Secret Service

macOS: generic password items through the Security framework (what keyring-rs uses). aws-vault and gh use the same store. No known size problem was found in the sources I read (not verified for large items). First access by an unsigned or changed binary can show a keychain prompt; the node binary identity is what the OS sees, so users may get prompts after Node upgrades (unverified, plausible).

Linux: needs a running Secret Service on the session D-Bus and an unlocked collection. Not present on servers, containers, WSL without setup, or SSH sessions without a user bus. Headless fallback must be a first class path, not an afterthought. aws-vault's documented Linux order is secret-service, then kwallet, keyctl, pass, passage, and finally an encrypted file ("the least-preferred option"); see https://www.offsecblog.com/2026/11/aws-vault-for-keeping-aws-credentials.html and https://byteness.github.io/aws-vault/docs/backends/ (the ByteNess fork, which describes itself as a maintained fork of an abandoned project).

### 1.5 `pass` as an optional backend

Keep `src/session/pass.ts` essentially as is, move it behind the interface, and only auto select it when (a) the platform is not win32, (b) `pass` answers, and (c) the legacy entry exists, or the user sets `secretBackend: "pass"`. It is the only backend that works today, so it is the migration source. On Windows it is not offered (gopass on Windows is unverified; not researched).

### 1.6 Encrypted file fallback

Use Node built in `crypto`, no new dependency: `scrypt` (`crypto.scrypt` exists since v10.5.0) to derive a 32 byte key from a passphrase, `aes-256-gcm` with a random 12 byte IV, and a random 16 byte salt, stored in a small versioned JSON envelope: `{ v, kdf: "scrypt", N, r, p, salt, iv, tag, ct }`. Authenticate the header as AAD. Alternative: `age` (24.5k stars, last push 2026-08-29, Go tool with scrypt passphrase mode): it needs an external binary or a JS port (not evaluated), so I do not recommend it for a Node CLI that wants zero native extras.

Where the key comes from, in order:

1. `ALEXACTL_SESSION_KEY` env (CI, containers). Documented caveat: env vars are readable by other processes of the same user (the 1Password CLI docs say to assume processes on your computer can read other processes' environment).
2. `ALEXACTL_SESSION_KEY_FILE` pointing at a file (Docker or systemd secrets style).
3. Random key stored in the OS keychain (option A above).
4. Interactive passphrase prompt (TTY only), via scrypt.

Do not derive the key from machine identifiers and call it secure; that is obfuscation.

### 1.7 Environment injection for CI and headless

Prior art: Vercel CLI accepts `--token` or `VERCEL_TOKEN` and recommends the env var for CI because argv is visible in process lists (https://vercel.com/docs/cli/global-options). 1Password CLI supports service accounts via `OP_SERVICE_ACCOUNT_TOKEN` and warns about environment visibility (https://developer.1password.com/docs/cli/secrets-environment-variables/). npm supports `${VAR}` substitution in `.npmrc` so tokens need not be written to disk (https://docs.npmjs.com/cli/v11/configuring-npm/npmrc). For alexactl: `ALEXACTL_SESSION` (the JSON itself, read only, never written back) and `ALEXACTL_SESSION_FILE` (path). Because refresh writes the session back (login.md), an env sourced session cannot persist a refreshed token; the store must report `readOnly: true` and the refresh path must either skip persisting with a clear stderr notice or write to a configured writable backend. This is a behaviour decision for the Thinker, not settled here.

### 1.8 How other CLIs solve it

| CLI | Approach | Source |
|---|---|---|
| gh | Token goes to the system credential store; "If a credential store is not found or there is an issue using it gh will fallback to writing the token to a plain text file." Open issue #10108 asks it to error instead of falling back to insecure storage. | https://cli.github.com/manual/gh_auth_login , https://github.com/cli/cli/issues/10108 |
| aws-vault | Pluggable backends chosen by `--backend` or `AWS_VAULT_BACKEND`: keychain, wincred, winhello, secret-service, oo7, kwallet, keyctl, pass, passage, file, 1Password. Auto order per platform with `file` last on Linux. | https://byteness.github.io/aws-vault/docs/backends/ |
| 1Password CLI | Not a store; resolves references at run time. Service account token via env for automation. | https://developer.1password.com/docs/cli/secrets-environment-variables/ |
| vercel | Token flag or `VERCEL_TOKEN`. Where interactive login stores its token was not checked. | https://vercel.com/docs/cli/global-options |
| npm | Tokens in `.npmrc` (plaintext, user file), with env var substitution. That plaintext is my background knowledge and the page fetched only confirmed substitution. | https://docs.npmjs.com/cli/v11/configuring-npm/npmrc |

The lesson from gh: silent plaintext fallback draws complaints. Lesson from aws-vault: an explicit backend setting plus a documented auto order.

## 2. Design

### 2.1 Interface

```ts
type BackendId = "env" | "keyring" | "pass" | "file";

interface ProbeResult {
  available: boolean;
  detail: string;          // human text for doctor, never secret material
  readOnly?: boolean;
  maxBytes?: number;       // e.g. 2560 for wincred blob, undefined if unbounded
}

interface SecretStore {
  readonly id: BackendId;
  probe(): Promise<ProbeResult>;   // real round trip for keyring, no secrets in output
  get(name: string): Promise<string | null>;
  set(name: string, value: string): Promise<void>;
  delete(name: string): Promise<void>;
}
```

`createSessionStore` keeps its `SessionStore` contract (`load`, `save`) and takes a `SecretStore` plus the entry name. `passClient` stays injectable for the existing tests; add a `PassSecretStore` adapter over it.

Concrete backends:

| Backend | Stored value | Notes |
|---|---|---|
| `env` | reads `ALEXACTL_SESSION` or `ALEXACTL_SESSION_FILE` | `set` throws `ReadOnlyStoreError` |
| `keyring` | service `alexactl`, account `session` (option B) or `session-key` (option A) | pin Linux to secret-service, async API, round trip probe |
| `pass` | existing entry `alexactl/session` | non-win32 only |
| `file` | `session.enc` envelope in data dir, written 0600 on POSIX | key source per 1.6 |

For option A, `keyring` plus `file` compose: a `KeyringKeyProvider` supplies the key to `file`. So really the backend ids are "where is the key" (env, keyring, passphrase) crossed with "where is the blob" (file) or, for `pass`, a self contained store.

### 2.2 Selection order

1. `ALEXACTL_SESSION` or `ALEXACTL_SESSION_FILE` set: use `env` (read only).
2. Config key `secretBackend` (and env `ALEXACTL_SECRET_BACKEND`) set to a specific id: use it, fail loudly if unavailable. No fallback.
3. Auto: `keyring` if probe passes, else `pass` if the legacy entry exists and platform allows, else `file` with key from `ALEXACTL_SESSION_KEY` or passphrase on a TTY, else error telling the user the options. No plaintext unless `secretBackend: "plaintext"` is chosen deliberately and doctor shows a warning every time.

Reads should also check the legacy `pass` entry when the primary is empty (migration, below). The first save always goes to the selected backend.

### 2.3 Doctor reporting

Add checks: selected backend and why; each backend probe result (available, detail); session size in bytes against `maxBytes` when applicable; for `file`, key source and file mode (POSIX) or ACL note (Windows); legacy `pass` entry present and not yet migrated (warn); env backend read only note; `secretBackend` set but unavailable (fail). The current doctor checks named "pass available" and "pass / session" become backend neutral. Output must never print secret material, only presence, sizes and ages, as `loginCheck` does today.

### 2.4 Migration from `pass`

- Do not auto delete. On a successful load from `pass` while the selected backend is something else, copy the session to the selected backend, verify by reading back and comparing, print one stderr line, and leave `pass` untouched.
- Offer `alexactl session migrate [--remove-source]` for explicit cleanup, with `--yes` consent consistent with the rest of the tool.
- Region and `capturedAt` fields carry over unchanged. Concurrent runs: write the file atomically (temp file in the same dir, then rename; on Windows rename over an existing file can fail with EPERM if open, so retry briefly).

## 3. Directories

### 3.1 Conventions

| Kind | Linux | macOS | Windows |
|---|---|---|---|
| config | `$XDG_CONFIG_HOME` or `~/.config` | `~/Library/Preferences` (env-paths) | `%APPDATA%` (roaming) |
| data | `$XDG_DATA_HOME` or `~/.local/share` | `~/Library/Application Support` | `%LOCALAPPDATA%` |
| state / log | `$XDG_STATE_HOME` or `~/.local/state` | `~/Library/Logs` (env-paths log) | `%LOCALAPPDATA%` |
| cache | `$XDG_CACHE_HOME` or `~/.cache` | `~/Library/Caches` | `%LOCALAPPDATA%` |

Source for env-paths mappings: https://github.com/sindresorhus/env-paths (README; v4.0.0 released 2026-01-24, MIT, 456 stars, `type: module`, `engines.node >=20`, 0 open issues). Note the default `-nodejs` suffix on every path (for example `MyApp-nodejs`), on Windows an extra `\Config` or `\Data` subfolder, and on macOS config goes under `Preferences`, which is a plist directory by Apple convention and an odd home for `config.json`. Passing `suffix: ""` removes the `-nodejs` part.

### 3.2 Library or hand rolled

Both are viable. I lean to hand rolled (about 40 lines, one test file) because the rules we need are specific: keep the documented Linux path exactly `~/.config/alexactl`, keep `ALEXACTL_CONFIG_DIR`, put macOS config under `Application Support` rather than `Preferences`, and detect a legacy directory. `env-paths` with `suffix: ""` is the lower effort alternative and is well maintained; its macOS `Preferences` and Windows `\Config` subfolder choices would need to be accepted or overridden.

### 3.3 Proposal

- `ALEXACTL_CONFIG_DIR` keeps meaning "everything lives here" (config.json, snapshots, audit.jsonl, session.enc) exactly as today, so existing scripts and tests do not change. Add optional `ALEXACTL_DATA_DIR`, `ALEXACTL_STATE_DIR`, `ALEXACTL_CACHE_DIR` only if the split is adopted.
- Default, no overrides: Linux `~/.config/alexactl` (unchanged), macOS `~/Library/Application Support/alexactl`, Windows `%APPDATA%\alexactl`. Keep everything in one directory per OS to start. The XDG data/state split for snapshots and the audit log is a cosmetic gain and a migration cost; defer it.
- Migration from `~/.config/alexactl` on macOS and Windows: on Linux nothing moves. On macOS, a user who ran the tool under the old path has `~/.config/alexactl`. Rule: if the new default dir does not exist and the legacy `~/.config/alexactl` does, keep using the legacy dir and have doctor say so with the one line command to move it. No silent move of audit and snapshots, which are evidence.
- Create dirs with `mkdirSync({ recursive: true, mode: 0o700 })`. The `mode` is ignored on Windows (section 4).
- Home dir comes from `os.homedir()`, which handles Windows `USERPROFILE`. Read `APPDATA` and `LOCALAPPDATA` from env with a fallback to `os.homedir()` subpaths when unset (some CI and service contexts lack them; unverified).

## 4. File permissions on Windows

Node docs: for `fs.open`, "mode sets the file mode (permission and sticky bits), but only if the file was created. On Windows, only the write permission can be manipulated", and for chmod: "on Windows only the write permission can be changed, and the distinction among the permissions of group, owner, or others is not implemented." (https://nodejs.org/api/fs.html). So 0600 is a no-op for confidentiality on Windows and `statSync().mode & 0o777` will not return 0o600 or 0o700 there.

Options:

| Option | Effort | Notes |
|---|---|---|
| Document only | S | Files under `%APPDATA%` and `%LOCALAPPDATA%` inherit the user profile ACL, which by default grants the user, SYSTEM and Administrators (my background knowledge, unverified here). Doctor prints a one line note on win32. |
| Harden with `icacls` | M | Spawn `icacls <path> /inheritance:r /grant:r "<DOMAIN\user>:(F)"` without a shell. `/inheritancelevel:e|d|r` is documented at https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/icacls . Pitfalls: user name resolution (`%USERDOMAIN%\%USERNAME%` or SID `*S-1-5-...`), localized group names, failure under restricted shells, and it makes the file inaccessible to backup tools. Best effort, never fatal. |
| Native ACL via addon | L | Not worth it. |

Recommendation: document, then add a best effort `icacls` hardening for `session.enc` and the config dir behind a small `hardenPrivate(path)` helper, warn and continue on failure. With envelope encryption the file is useless without the key, which reduces how much the ACL matters.

### Making the 0600 tests portable

Affected tests (from grep): `audit.test.ts` lines 41 and 42, `snapshot.test.ts` lines 44 and 45, and anything similar added for routines export. Approach:

1. Add `src/utils/privateFs.ts` with `writePrivateFile(file, data, opts)`, `ensurePrivateDir(dir)`, `appendPrivate(file, line)` that apply mode on POSIX and call `hardenPrivate` best effort on win32. Production code in `snapshot.ts`, `audit.ts` and `routines.ts` uses these helpers.
2. Add a test helper `expectPrivateMode(path, mode)` that asserts `stat.mode & 0o777` equals the mode on POSIX and on win32 only asserts the file exists and is not a symlink. Or gate with `const posixIt = process.platform === "win32" ? it.skip : it`. Prefer the helper over skipping so the rest of each test still runs on Windows.
3. Replace `fs.mkdtempSync(path.join(os.tmpdir(), ...))` as is (works on Windows). Add `fs.rmSync(dir, { recursive: true, force: true, maxRetries: 3 })` in cleanup because Windows holds handles longer (unverified, common practice).
4. Tests that use "a file where a directory is expected" (`blocker` in audit and snapshot tests) rely on ENOTDIR or EEXIST codes; Windows can return different codes (unverified). Assert on the thrown behaviour, not the errno, or check on a Windows runner.
5. Tests that `chmod` or run as non root to force write failures must be gated.

## 5. Login proxy on Windows, macOS, Linux

### 5.1 Binding

Today: 0.0.0.0 and a printed LAN URL. Consequences: Windows Defender Firewall shows an allow/block dialog the first time an application listens with no allow rule (Microsoft: "a dialog box prompts the user to either allow or block an application's packets the first time the app is launched or tries to communicate in the network"; if the user declines, block rules are created, and the tool then silently fails for LAN clients). macOS shows an "allow incoming connections" alert only when the application firewall is enabled and the binary is not already allowed; it appears for unsigned binaries and `node` (https://support.apple.com/guide/mac-help/block-connections-to-your-mac-with-a-firewall-mh34041/mac , https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules). Whether binding only to 127.0.0.1 avoids the prompt on both OS was not confirmed from a source; I believe it does on Windows (loopback is generally exempt) and on macOS, but treat it as unverified and test on both.

The safety doc also records the risk: password and OTP cross the LAN in cleartext HTTP between the browser and the proxy.

Recommendation:

- Default `proxyListenBind` to `127.0.0.1` and set `proxyOwnIp` to `127.0.0.1`. The URL is `http://127.0.0.1:3350/`. Works when the browser is on the same machine, which is the common desktop case, with no firewall prompt expected.
- Add `--lan` (or config `proxyBind: "lan"`) to bind 0.0.0.0 and print the first non internal IPv4 address (existing `listLanAddresses`), with a stderr warning that credentials will cross the network in cleartext, and mention the firewall prompt. Allow `--bind <addr>` for an exact interface such as a Tailscale or VPN address.
- Fix the address choice: `os.networkInterfaces()` order is not meaningful. Filter out link local 169.254.x.x, skip known virtual adapters (docker0, vEthernet, vboxnet, utun, tailscale only if not asked) where identifiable, and print all candidates when more than one remains. Windows and macOS laptops routinely have several (VPN, Hyper-V, WSL).
- IPv6: Node on Windows can resolve `localhost` to `::1`. Print a literal `127.0.0.1` rather than `localhost`.
- Because alexa-cookie2 checks the `Host` header against `proxyOwnIp:proxyPort` (see above), the user must open exactly the printed host. A browser on another machine using SSH forwarding also presents `127.0.0.1:3350`, which matches. Using `localhost:3350` may not match (unverified; check `proxy.js` behaviour before documenting it as supported).

### 5.2 Opening the browser

`open` package: 11.0.4, 2026-09-14, MIT, 3524 stars, `type: module`, `engines.node >=20`. It uses spawn rather than exec, bundles xdg-open, and supports WSL paths to Windows apps (https://github.com/sindresorhus/open). Add `--open` and default it on when stdout is a TTY, `DISPLAY` or a Windows/macOS session exists, and there is no `SSH_CONNECTION` (the last two checks are my heuristic, unverified). Validate that the URL is the one we built; the `open` README warns that sanitising the target is up to the caller. A tiny alternative is spawning `start`, `open` and `xdg-open` by hand, but that re-implements what `open` already handles (Windows `start` quoting and `&` in URLs are a known trap).

### 5.3 Headless server

Document: on the server run `alexactl login` (default 127.0.0.1:3350), on the laptop run `ssh -L 3350:127.0.0.1:3350 user@server`, then open `http://127.0.0.1:3350/` locally. Port is configurable through `proxyPort`. This keeps credentials off the LAN, needs no firewall change, and removes the need for `--lan` in the common case. The `ssh -L` syntax is standard OpenSSH, not fetched. Also keep a documented route to import an already captured session through `ALEXACTL_SESSION_FILE`.

Add a proxy idle timeout (safety.md already notes there is none in the todo). Not strictly cross-platform, but it matters more once Windows and macOS users run it interactively.

## 6. CI, packaging and build

### 6.1 CI matrix

GitHub-hosted labels (https://docs.github.com/en/actions/reference/runners/github-hosted-runners, fetched 2026-11-29): `windows-latest` maps to Windows Server 2025 (x64), `macos-latest` is an arm64 M1 image (macos-15 or macos-26 family), Intel macOS is `macos-15-intel` or `macos-26-intel`, Linux arm64 and `windows-11-arm` exist. The ubuntu latest label currently points to a 24.04 or 26.04 class image; pin if reproducibility matters.

Suggested `ci.yml` job:

```yaml
strategy:
  fail-fast: false
  matrix:
    os: [ubuntu-latest, macos-latest, windows-latest]
    node: [22, 24]
runs-on: ${{ matrix.os }}
defaults:
  run:
    shell: bash
```

Keep typecheck, lint and format-check on ubuntu only if time matters, but run test, build and the `node dist/index.js --version` smoke test on all six combinations. Add one extra job later for `macos-15-intel` and `ubuntu-24.04-arm` and `windows-11-arm` to exercise the native keyring prebuild on every platform triple (the keyring tests must be able to run without a real keychain; use the file backend in CI, and an optional keyring round trip test that skips when the probe fails). Linux CI has no Secret Service, which is a useful negative test for the probe.

`npm ci` on Windows pulls the right optional dependency (`@napi-rs/keyring-win32-x64-msvc`). Known npm pitfall: a lockfile generated on one OS can omit optional dependencies for another OS (npm issue about optional dependencies and lockfiles; not re-verified here). Verify that `npm ci` installs the keyring binary on all three runners and fail the job if `require("@napi-rs/keyring")` throws.

`release.yml` publish can stay on ubuntu. Tags use bash already (`shell: bash` set).

### 6.2 Path separators

Search for string concatenated paths and `split("/")`. The code mostly uses `path.join` (config.ts, program.ts, snapshot.ts). Jest `moduleNameMapper` regex `^(\.{1,2}/.*)\.js$` operates on import specifiers, which use forward slashes on all OS, so it is fine. Test fixtures that compare paths to literals need `path.join` or `path.sep` normalisation.

### 6.3 Line endings

There is no `.gitattributes` in the repo. Without it, Windows checkouts with `core.autocrlf=true` convert to CRLF, which breaks Prettier `--check` (default `endOfLine` is `lf` since Prettier 2.0) and, worse, can put `\r` in the `#!/usr/bin/env node` line of source files that are published from a Windows machine. Prettier docs recommend `* text=auto eol=lf` in `.gitattributes` (https://prettier.io/docs/options). Git docs: when `text` is set and no `core.eol` is configured the working tree default is `eol=crlf` on Windows (https://git-scm.com/docs/gitattributes). Add:

```
* text=auto eol=lf
*.png binary
```

Also add `.editorconfig` with `end_of_line = lf`. After adding, run `git add --renormalize .` once.

### 6.4 Shebang, bin shims, postbuild

- npm creates `.cmd` and PowerShell shims for `bin` entries on Windows via cmd-shim ("used in npm to create executable scripts on Windows, since symlinks are not suitable for this purpose there", https://github.com/npm/cmd-shim). The shebang is read from the file to pick the interpreter; `#!/usr/bin/env node` is the standard portable form. Nothing in package.json needs to change for the shim. Whether the shim breaks when `dist/index.js` has CRLF in the shebang was not verified; the `.gitattributes` above prevents the question.
- `tsc` keeps the shebang (todo.md says so).
- `postbuild` currently uses `node -e "require('node:fs').chmodSync(...)"`. Inline `-e` with nested quotes is run through `cmd.exe` on Windows by npm, where single quotes inside double quotes survive, so it probably works, but `chmod` does nothing useful on Windows, and in an ESM package `-e` is evaluated as CommonJS by default so `require` works (unverified on Node 24). Replace it with `scripts/postbuild.mjs` that does the chmod only when `process.platform !== "win32"`, and wire `"postbuild": "node scripts/postbuild.mjs"`. npm also sets the executable bit on bin targets when installing on Unix (my background knowledge, unverified in this research), so the chmod mostly matters for running `dist/index.js` directly from a local build.
- Test the packed tarball: add a CI step `npm pack` then `npm i -g ./andremmfaria-alexactl-*.tgz` then `alexactl --version` on all three OS, to exercise the real shim instead of `node dist/index.js`.
- `publishConfig` points at GitHub Packages; `npm i -g` from there needs an auth token on every OS. Not a cross-platform issue, but the install docs should state the `.npmrc` location per OS (`%USERPROFILE%\.npmrc` on Windows).

### 6.5 Jest ESM on Windows

The jest script is `node --experimental-vm-modules node_modules/jest/bin/jest.js`, which sets the flag by invoking `node` directly, not through an environment variable, so it needs no `cross-env`. The Jest docs mention `cross-env` only for the `NODE_OPTIONS` form (https://jestjs.io/docs/ecmascript-modules). `@swc/jest` and `@swc/core` ship platform prebuilds (not verified for win32 arm64). Watch for: path separators in snapshot or `toMatch` assertions, `os.tmpdir()` 8.3 short names on Windows runners (`RUNNER~1`) breaking string equality between `realpath` and the original path, and slower file operations producing timeouts.

### 6.6 File names with colons

`snapshot.ts` already replaces `:` and `.` with `-` when building the name from the ISO timestamp, so snapshot names are safe. Node docs warn that characters `< > : " / \ | ? *` are reserved on Windows and "under NTFS, if the filename contains a colon, Node.js will open a file system stream" (https://nodejs.org/api/fs.html), which would silently write an alternate data stream. Check the remaining writers: `routines export` (`routines.ts` line 78 takes a caller supplied `filePath`, so the default name, if any, must not be built from an ISO string), and `safe(targetLabel(...))` in snapshot names: confirm `safe()` strips `<>:"/\|?*`, trailing dots and spaces, and Windows reserved names (CON, PRN, AUX, NUL, COM1..9, LPT1..9). Also cap total path length (260 character legacy limit; Node 22 on modern Windows can exceed it when long paths are enabled, unverified). Add a unit test that feeds hostile labels through `safe()`.

### 6.7 Other

- `process.stderr.isTTY`-based pretty logging works on Windows terminals; pino-pretty colour uses ANSI, supported in Windows Terminal and modern conhost (unverified). `pino.destination({ dest: 2, sync: true })` on Windows pipes can throw EAGAIN in some shells historically (unverified); add a smoke test.
- Ctrl+C handling during login: SIGINT is delivered on Windows consoles for Ctrl+C but SIGTERM semantics differ (Node docs on signals, not re-fetched).
- Case insensitive file systems (macOS default, Windows): two snapshot names differing only by case collide. Names include timestamps, so this is unlikely.

## 7. Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Session exceeds the Windows 2560 byte credential blob limit and `save` fails or truncates | High (assumed, unmeasured) | High on Windows | Envelope encryption (option A), probe reports `maxBytes`, size check before write |
| R2 | `@napi-rs/keyring` silently falls back to non persistent keyutils on Linux, session lost at reboot | High on headless Linux unless pinned | High | Pin `linux.store: "secret-service"`, round trip probe, test on Linux CI |
| R3 | No keyring and no key on headless host, users blocked | High | Medium | env and file backends, clear error with next steps, doctor guidance |
| R4 | Silent plaintext fallback leaks secrets (gh style) | Medium if added carelessly | High | No plaintext unless explicitly selected, doctor warns every run |
| R5 | Optional dependency platform package missing (lockfile or `--omit=optional`, musl, unsupported arch) | Medium | Medium | Load keyring lazily with try/catch, treat as probe failure, fall through |
| R6 | Keychain prompts or access denials on macOS after Node or binary change | Medium (unverified) | Low | Document, doctor message |
| R7 | Config dir change strands existing users or loses audit and snapshots | Medium | High (evidence loss) | Linux path unchanged, legacy dir detection, no auto move |
| R8 | Windows file perms are not enforced, snapshots and exports world readable within the profile | Medium | Medium | Document, best effort icacls, encrypt the session so only snapshots and exports remain |
| R9 | Tests fail on Windows (mode asserts, errno, tmp short names) | High until fixed | Medium (CI red) | Helpers in section 4, run matrix before merging backend work |
| R10 | Firewall prompts and unexpected LAN exposure of the login proxy | High today | Medium | Default to 127.0.0.1, `--lan` opt in with warning |
| R11 | Printed LAN IP wrong with VPN, Hyper-V, WSL, docker adapters | High on dev laptops | Low | Filter, list candidates, allow `--bind` |
| R12 | `Host` header match in alexa-cookie2 breaks with `localhost` vs `127.0.0.1` or forwarded ports | Medium (unverified) | Medium | Print and document only the exact `127.0.0.1` URL, test with SSH forwarding |
| R13 | CRLF checkout corrupts shebang or fails Prettier on Windows | High without `.gitattributes` | Medium | `.gitattributes`, `.editorconfig`, renormalize |
| R14 | Windows reserved or colon characters in snapshot or export names | Low (colons already handled) | Medium (ADS silent write) | Harden `safe()`, tests |
| R15 | Atomic rewrite fails on Windows (EPERM rename over open file) | Low | Medium | temp file plus rename with short retry |
| R16 | Dependency supply chain: native binaries from one maintainer (Brooooooklyn), 109 stars, but 7.26M weekly downloads | Low | High | Pin versions, lockfile, keep the wrapper thin so the backend is swappable, consider `cargo auditable` data in the binaries (README mentions it) |
| R17 | Secrets in env vars readable by same user processes | Certain by design | Low to Medium | Document, prefer `_FILE` variant |
| R18 | Amazon behaviour or terms unaffected by platform, but a Windows or macOS login from a new device fingerprint could trigger CAPTCHA | Unknown | Medium | Out of scope; keep the CAPTCHA policy as is |

## 8. Ordered work items

Effort: S under half a day, M about 1 to 2 days, L 3 to 5 days.

| # | Item | Effort | Depends on |
|---|---|---|---|
| 1 | Add `.gitattributes` (`* text=auto eol=lf`), `.editorconfig`, renormalise. Replace inline `postbuild` with `scripts/postbuild.mjs` guarded by platform. | S | none |
| 2 | Add `src/utils/privateFs.ts` (private write, dir, append) and the `expectPrivateMode` test helper. Switch `snapshot.ts`, `audit.ts`, `routines.ts` and their tests to them. Harden `safe()` and add hostile name tests. | M | 1 |
| 3 | Expand CI to the ubuntu, macos, windows by Node 22, 24 matrix with `shell: bash`, plus the `npm pack` and global install smoke test. Fix whatever fails (expect test fixes). | M | 1, 2 |
| 4 | `paths.ts`: directory resolver with `ALEXACTL_CONFIG_DIR` override, per OS defaults, legacy dir detection, doctor line. Keep Linux unchanged. Tests with injected env and platform. | M | 3 |
| 5 | Define `SecretStore` and refactor `sessionStore` onto it. Move `pass.ts` behind a `PassSecretStore` adapter, keep existing tests green. Add `env` backend and the config keys `secretBackend`. | M | 4 |
| 6 | `keyring` backend over `@napi-rs/keyring` with lazy import, Linux pin, round trip probe, async API. Confirm ESM import works under Node 22 and 24 on all three runners. | M | 5 |
| 7 | Encrypted `file` backend (scrypt, AES-256-GCM, versioned envelope, atomic write) with key providers: env, key file, keyring held random key, TTY passphrase. Decide A vs B for Windows; implement A. | L | 5, 6 |
| 8 | Selection logic, doctor backend checks (probes, size vs limit, key source, legacy pass present), `session migrate` command, read time migration from `pass`. Update `docs/safety.md`, `login.md`, `installation.md`. | M | 6, 7 |
| 9 | Login proxy: default 127.0.0.1, `--lan` and `--bind`, address filtering, `--open` through the `open` package, idle timeout, docs for SSH forwarding. Verify the `Host` match behaviour first. | M | 3 |
| 10 | Best effort `icacls` hardening on Windows, with doc note. | S to M | 2 |
| 11 | Extra CI jobs for arm64 and Intel runners to check native prebuilds. Windows and macOS manual smoke test of keyring and login. | S | 6 |
| 12 | Optional: XDG data/state split for snapshots and audit, with migration. | M | 4 (defer) |

Rough total: 10 to 14 working days for items 1 to 11, with items 6, 7 and 9 holding most of the uncertainty.

## Confidence assessment

- High confidence: `@napi-rs/keyring` release dates, stars, licence, optional platform packages and Linux silent keyutils fallback (npm registry, npm page, GitHub README); keytar archived (GitHub API, issue page) and `@github/keytar` deprecated (npm registry); 2560 byte Windows blob limit (Microsoft docs and the wincred maintainer); Node fs Windows permission caveat and colon/ADS warning (Node docs); env-paths mappings and `-nodejs` suffix (README); `open` stats; gh plaintext fallback (gh manual); aws-vault backend list and fallback order (aws-vault docs and one blog); runner labels (GitHub docs); alexa-cookie2 `proxyOwnIp` host matching (read from node_modules); repo facts (read directly).
- Medium confidence: the UTF-16 encoding that halves the Windows limit to about 1280 characters (one third party source, not confirmed in keyring-rs docs); cross-keychain internals (README plus a DeepWiki page, which is generated); Windows and macOS firewall prompt triggering conditions (Microsoft and Apple pages describe the prompt; loopback exemption not confirmed).
- Could not verify: actual size of a real alexactl session (no login allowed); whether `@napi-rs/keyring` imports cleanly from ESM on Node 22 and 24 on Windows and macOS; whether loopback binding avoids both firewall prompts; `localhost` vs `127.0.0.1` `Host` matching inside alexa-cookie2; macOS keychain prompt behaviour across Node upgrades; npm setting the executable bit on bin files at install; default ACLs on `%APPDATA%` subfolders; `icacls` behaviour in restricted environments; `@swc/core` prebuild availability on win32 arm64; pino sync stderr behaviour on Windows pipes; where vercel stores an interactively obtained token; `gopass` as a Windows `pass` substitute; the lockfile optional dependency pitfall (background knowledge); 1Password and aws-vault Windows details beyond their docs.

## Sources

- https://www.npmjs.com/package/@napi-rs/keyring : version, downloads, dependents, update date
- https://registry.npmjs.org/@napi-rs/keyring : engines, optional platform packages, release times
- https://github.com/Brooooooklyn/keyring-node : stars, README, Linux store selection, notarization, cargo auditable
- https://github.com/Brooooooklyn/keyring-node/releases : 2.0.0 to 2.1.2 dates
- https://github.com/atom/node-keytar/issues/482 : archive notice (2022-12-15)
- https://registry.npmjs.org/keytar and https://registry.npmjs.org/@github/keytar : last release and deprecation message
- https://github.com/magarcia/cross-keychain , https://www.npmjs.com/package/cross-keychain , https://deepwiki.com/magarcia/cross-keychain/3.2-windows-backends : cross-keychain facts
- https://learn.microsoft.com/en-us/windows/win32/api/wincred/ns-wincred-credentiala : blob size 5*512
- https://github.com/danieljoos/wincred/issues/18 : 2560 byte limit reproduced, no workaround
- https://github.com/githits-com/githits-cli/blob/95ff66a7/src/services/chunking-keyring-service.ts : chunking design and UTF-16 claim
- https://cli.github.com/manual/gh_auth_login and https://github.com/cli/cli/issues/10108 : gh storage and fallback
- https://byteness.github.io/aws-vault/docs/backends/ and https://www.offsecblog.com/2026/11/aws-vault-for-keeping-aws-credentials.html : aws-vault backends and order
- https://developer.1password.com/docs/cli/secrets-environment-variables/ : env var exposure warning, service accounts
- https://vercel.com/docs/cli/global-options : `VERCEL_TOKEN`
- https://docs.npmjs.com/cli/v11/configuring-npm/npmrc : env substitution in npmrc
- https://nodejs.org/api/fs.html : Windows mode caveats, reserved characters, ADS
- https://nodejs.org/api/crypto.html : `crypto.scrypt`
- https://github.com/sindresorhus/env-paths and https://registry.npmjs.org/env-paths : paths and stats
- https://github.com/sindresorhus/open and https://registry.npmjs.org/open : browser opening
- https://learn.microsoft.com/en-us/windows/security/operating-system-security/network-security/windows-firewall/rules : firewall prompt
- https://support.apple.com/guide/mac-help/block-connections-to-your-mac-with-a-firewall-mh34041/mac : macOS firewall alert
- https://learn.microsoft.com/en-us/windows-server/administration/windows-commands/icacls : icacls inheritance options
- https://github.com/npm/cmd-shim : Windows bin shims
- https://docs.github.com/en/actions/reference/runners/github-hosted-runners : runner labels
- https://git-scm.com/docs/gitattributes and https://prettier.io/docs/options : line ending guidance
- https://jestjs.io/docs/ecmascript-modules : Jest ESM and Windows `cross-env`
- https://api.github.com/repos/FiloSottile/age : age stats
- Repo files read: `src/session/pass.ts`, `sessionStore.ts`, `authProxy.ts`, `src/utils/config.ts`, `logging.ts`, `src/cli/commands/login.ts`, `doctor.ts`, `routines.ts`, `src/gateway/decorators/snapshot.ts`, `audit.ts`, `src/cli/program.ts`, their tests, `package.json`, `.github/workflows/*.yml`, `docs/safety.md`, `docs/login.md`, `docs/usage.md`, `docs/todo.md`, `node_modules/alexa-cookie2`.
