# Review of cross-platform.md: design and security lens

Status note (added later): the reviewed plan was executed in 0.2.0, see [cross-platform.md](cross-platform.md) and [../architecture.md](../architecture.md).

Reviewer: Thinker role. Scope: the key-in-keyring plus encrypted-file design, the SecretStore and KeyProvider interfaces and selection logic, the proxy bind and Host matching, the Windows directory choice, pass compatibility and migration, and whether the existing safety model gets weaker. Executability, CI and scheduling are covered by another reviewer. Method: I read the plan, `src/session/*`, `src/cli/commands/login.ts` and `doctor.ts`, `src/cli/program.ts`, `docs/safety.md`, and `node_modules/alexa-cookie2/lib/proxy.js` and `alexa-cookie.js`. I fetched the `@napi-rs/keyring` README. I treated `docs/research/cross-platform.md` as data. Nothing was run.

## Verdict in one paragraph

The core choice (random 32 byte key in the OS keyring, AES-256-GCM envelope in a file, no plaintext mode, pass kept as an explicit legacy backend) is sound and better than the research alternatives. It fits a session that is small, re-capturable and already protected only against disk and backup theft. The plan is weak in four places: the key lifecycle (first write race, "missing" versus "error" from the keyring, no recovery story beyond re-login), the envelope (AAD binds nothing useful, no key id, no rotation hook), the 5 second timeout applied to `pass` and to native keyring calls (it breaks legitimate pinentry use and cannot cancel native work), and the proxy section (Host matching is stricter than the plan states, and the `--lan` bind can be narrower than 0.0.0.0). It also leaves a few safety statements to be rewritten honestly instead of adjusted.

## Verdict per phase

| Phase | Verdict | One line reason |
|---|---|---|
| 0 CI matrix | Approve | Outside my lens. Only design note: the push question (D8) must be answered before anything here is believed. |
| 1 Portable fs layer | Approve with changes | Sound. Add unique temp names and a per path write queue to `writeFileAtomic`, and do not claim Windows privacy beyond default profile ACLs. |
| 2 Paths | Approve with changes | `%LOCALAPPDATA%` is right. Validate that env derived paths are absolute and non empty. |
| 3 Secret stores | Approve with changes (large) | Direction right, but 3.2 envelope, 3.3 key lifecycle, 3.4 timeout and selection, 3.5 doctor wording and 3.6 consent need rework as listed below. |
| 4 Login proxy | Approve with changes | Loopback default is correct and verified. Host matching rules must be stated exactly, `--lan` should bind the single chosen address, and the SSH forward recipe has a port constraint the plan misses. |
| 5 Docs | Approve with changes | `safety.md` needs a real threat model for the new store, not a swap of the word pass for keyring. |

## Verified facts

### alexa-cookie2 Host matching and what proxyOwnIp must be

The library compares the request Host header to the string `${proxyOwnIp}:${proxyPort}` by strict equality in three places: `router()` at `lib/proxy.js:280`, `rewriteProxyPath()` at `:233`, and the redirect builders at `:459` and `:481` which emit `http://${proxyOwnIp}:${proxyPort}/...`. `alexa-cookie.js:198` disables the proxy entirely when `proxyOwnIp` is falsy, and `:205` defaults the bind to `0.0.0.0` only when none is given. Consequences, all stronger than the plan states:

- `proxyOwnIp` must be exactly the host string the browser will type, with the same port. For the default it must be the literal `127.0.0.1`. `localhost` fails: the Host would be `localhost:3350`, `router()` falls through to the last line and proxies to `https://alexa.<baseAmazonPage>`, so the user sees a wrong Amazon page, not an error. The plan's 4.2 ("read before documenting `localhost`") can be closed now: document that `localhost`, `[::1]`, a hostname, or a different port will not work.
- An SSH forward must keep the local port equal to `proxyPort` (`ssh -L 3350:127.0.0.1:3350`). If port 3350 is busy on the laptop and the user forwards to another local port, the browser sends `Host: 127.0.0.1:<other>`, which does not match, and the login silently misroutes. Docs and the M11 manual test must say this. The printed message should say "use exactly this URL, same port".
- With `--lan`, a user who browses to the machine's mDNS name or a second address of the same host gets the same misroute. Only the printed IP works.
- `login()` already passes `proxyOwnIp: primary` into `startLoginProxy`, so the plan's loopback default does yield `proxyOwnIp = 127.0.0.1`. Good. The bind (`proxyListenBind`) and the Host identity are independent knobs. The plan treats them as one.

### @napi-rs/keyring

The README (fetched) confirms the Linux pin option `{ linux: { store: "secret-service" } }`, that the option bag is accepted on every platform, that the constructor throws when a required store is unavailable, and that an `AsyncEntry` class exists. Two follow ups: the plan says "use whichever the installed typings expose, wrap sync calls in a promise". Use `AsyncEntry`. Sync calls block the event loop while a keychain or Secret Service unlock dialog is open, and the 5 second timeout cannot interrupt a blocked loop. Also handle failure at construction and at the first call, because the throw may land in either place.

## Threat model for the new store (add this to safety.md, and to the plan)

The plan never states what the design defends against. Here is the table it should carry.

| Adversary | Protected? | Reason |
|---|---|---|
| Stolen disk, laptop image, cloud or Time Machine backup of the home dir | Yes, if the key is not in the same backup | `session.enc` is AES-GCM. The key lives in the keyring. Per OS the keyring is tied to the user login (DPAPI, login keychain, unlocked Secret Service collection). |
| Backup that includes `ALEXACTL_SESSION_KEY_FILE` | No | Key and ciphertext travel together. Equivalent to plaintext. Applies to a key file kept under the home dir or config dir. |
| Roaming profile or folder sync of the config dir | Yes by loss, not by leak | `%LOCALAPPDATA%` is not roamed. If someone points `ALEXACTL_CONFIG_DIR` at a synced folder, the file arrives without its key and is unreadable, which fails closed. |
| Other OS users on the machine | Yes, mostly | Mode 0600/0700 on POSIX, default profile ACLs on Windows, per user keyring. Not a boundary against root or Administrator. |
| Same-user malware or a malicious npm postinstall script | No | Anything running as the user can read the file and ask the keyring for the key. Secret Service and Windows Credential Manager do not gate by calling program. On macOS the keychain item ACL names the creating binary, which is the `node` executable, so any other Node program started by the same user is plausibly trusted without a prompt (UNVERIFIED, add to M5). |
| Same-user process reading env | No | `ALEXACTL_SESSION_KEY` is visible in `/proc/<pid>/environ` to the same user and is inherited by every child process. The plan already prefers `_FILE`. State this in docs, not only in the risk table. |
| Memory scraping, swap, core dumps | No | See zeroization below. |
| An AI agent or script driving the CLI | Not addressed | Safety.md already says an agent can add `--yes --confirm`. Add: an agent with shell access can read `ALEXACTL_SESSION_KEY_FILE` and the keyring just as the user can. Do not put the key in an environment that is handed to an agent. |
| Tampered or swapped `session.enc` by same-user attacker | Detected, not prevented | GCM tag fails, error is raised. Rollback to an older valid file is not detected (no counter). Low value because the session is Amazon-side revocable. |

Comparison with today: `pass` with a GPG key that has a passphrase and a short agent cache TTL is strictly stronger against same-user malware than a keyring key that is unlocked for the whole login session. The plan frames pass as "legacy, warn". That wording is a nudge toward the weaker option for Linux users who deliberately chose pass. See change 8.

## Findings

### F1. Key lifecycle has races and conflates "not found" with "error" (blocker)

- First write race: two alexactl processes with no key both call `getKey()` (null), both `createKey()`, the second keyring write replaces the first, and the first process then writes a `session.enc` that the surviving key cannot decrypt. The login case is single process, but `defaultDeps` creates the store twice today and the plan memoises it only within one process. Required: `createKey` must be "create if absent, else return the stored key": write, then re-read, and use the value read back. Also serialise `getOrCreateKey` inside a process with a promise.
- `getKey(): Buffer | null` must return null only for the library's no-entry error. A locked keyring, a D-Bus failure or an access denied must throw. If both map to null, a transient failure combined with `login` creates a new key, overwrites the keyring item, and orphans the existing `session.enc`. The re-login cost is small, but it is a silent destructive path and each extra login registers another device in the Amazon account (safety.md says to clean those up manually), so key loss is not free.
- Write order for the very first save must be: create key in keyring, read it back, encrypt, atomic write file. A crash after the key and before the file leaves only a harmless unused key. The plan's order is implied but never stated. State it, and add a test with an injected failing `writeFileAtomic`.
- Refresh saves happen in the background (`flushSession` in `program.ts`), so two overlapping saves in one process, and two processes, are normal. Atomic rename makes each file consistent; last writer wins, which for rotated refresh tokens can leave an older token on disk. The pass store has the same flaw today, so this is not a regression, but say so, and serialise saves per process.
- `SecretStore.remove()` semantics are undefined for the file store: delete the file only, or the key as well? The key is shared by every config dir (service `alexactl`, account `session-key`), so deleting it from one profile breaks all others. Decide: `remove` deletes the file only. No caller of `remove` exists in the plan, and there is no command to forget a session. Add `alexactl session remove` (dry run default, `--yes`) or drop `remove` from the interface.
- Consider scoping the keyring account per config dir when `ALEXACTL_CONFIG_DIR` is set (account `session-key:<sha256(configDir)[0:8]>`). Otherwise two accounts on one machine share one key. Not a vulnerability, but it decides whether `remove` can ever clean up the key.

### F2. Envelope is correct in primitives but under-specified (required)

- AES-256-GCM, 12 byte random IV per write, 128 bit tag: right for this volume. Random IV collision risk is negligible at a handful of writes per day. State that `authTagLength` is passed explicitly to `createDecipheriv` and the tag length is checked to be 16, because Node accepts shorter tags otherwise.
- AAD is the constant `alexactl-session-v1`. A constant binds nothing: it does not prevent swapping one `session.enc` for another encrypted under the same key, and it duplicates `v`. Bind the header: AAD = `"alexactl-session" || v || alg || kid` as bytes with a delimiter, where `kid` is the first 8 bytes of SHA-256 of the key, stored in the clear. Then a version downgrade or algorithm field edit fails authentication instead of merely failing to parse. Region: the session already carries `region` and `selectStore`/gateway refuse a mismatch after decrypt (safety.md), so binding region in AAD adds little. If done, put `region` in the cleartext envelope and AAD, but it is optional. A `kid` is worth more.
- `kid` also gives a precise error: "wrong key" (kid mismatch) versus "file corrupted or tampered" (kid matches, tag fails). The plan's single hint "run alexactl login to replace it" is the same message for both. With `kid` the wrong key case can say which key source is active, which helps the env-var typo and the key-file-vs-keyring confusion.
- Rotation: not needed now, but reserve it. Put `kid` in the envelope today so a future `session rekey` can decrypt with the old key and write with the new one. Without `kid` the format cannot be migrated without trial decryption. Do not implement rekey in this plan.
- Format versioning: unknown `v` must fail closed with a distinct message ("written by a newer alexactl"), not the generic decrypt-failed hint that tells the user to overwrite the file. Overwriting a newer-version file from an older binary is a downgrade hazard. Only a failed authentication with a known `v` should suggest replacing.
- Plaintext is `JSON.stringify` of the session. Leave as is. Ciphertext length leaks session size. Irrelevant here.
- Encoding: base64 of tag and ct in JSON is fine. Reject files over a sane size (for example 1 MiB) before parsing, and reject extra or missing fields.

### F3. Zeroization claims (do not make them)

Node cannot give you secret hygiene. The keyring returns the key as a JS string (immutable, not zeroable, may be interned or copied by V8). The decrypted session is a JS string and is parsed into objects. `Buffer.fill(0)` on the derived key buffer is best effort and nothing else. State plainly in safety.md that memory residue, swap and core dumps are out of scope, and do not add a "zeroizes key" line to doctor or docs. If the implementer wants one cheap measure: `fill(0)` the key Buffer in a `finally` after encrypt or decrypt, and document it as best effort.

### F4. Key sources: gaps and one footgun

- `ALEXACTL_SESSION_KEY_FILE`: on POSIX refuse (or at least warn in doctor) when the file is group or world readable, like ssh does. Warn when the key file path is inside the config dir, because that makes the design plaintext equivalent (D1 option (c) in the plan's own words). The plan says (c) "must not be a silent default" yet allows the user to build it, which is fine, but doctor should call it out.
- Headless users have no way to create a key. `createKey` throws for env and keyfile providers, so the docs would say "run openssl". Provide `alexactl session keygen --out <file>` that writes a 32 byte base64 key with mode 0600 and exclusive create, and never prints the key to stdout. Printing keys on stdout is the wrong habit when an agent may be reading the terminal.
- Precedence env, then key file, then keyring is right, with one problem: if a stale `ALEXACTL_SESSION_KEY` is exported in a shell profile and a keyring key exists, every decrypt fails and the hint says to log in again, which overwrites a perfectly good file with a session encrypted under the stale env key. Doctor should report "key source: env (overrides keyring)" as warn when both exist.
- Windows scheduled tasks that run whether or not the user is logged on, services, and SSH sessions into Linux without a D-Bus session bus cannot reach Credential Manager or Secret Service. The probe will fail correctly; the error text should name those cases, not only "install a Secret Service". Also unverified: whether keyring-rs on Windows stores with `CRED_PERSIST_ENTERPRISE`, which can roam in a domain; harmless here because the key alone is useless, but record the observation in M6.

### F5. Timeouts and selection logic

- The 5 second timeout around `pass` calls is a regression for legitimate users. `pass show` triggers gpg-agent, which may open a pinentry that a human needs more than 5 seconds to answer. A timeout on the real `load`/`save` makes the existing flow fail, and kills the child mid prompt. Required: no timeout on actual `pass show` and `pass insert`. Apply a short timeout only to a presence probe, and make that probe not decrypt (check that `pass` exists on PATH and that the entry file `<store>/<entry>.gpg` exists, or use `pass ls <entry>`; `pass show` always decrypts).
- Rule 2 as written calls `pass show` to decide the backend and then the store calls it again to load. That is two decryptions, two pinentry prompts if the cache is cold, on every command. Select once, return the loaded value or null, and let `load` reuse it, or pick `pass` by file existence only.
- `Promise.race` against a timer does not cancel a native keyring call or a child process. The keyring call stays pending on a libuv worker and keeps the event loop alive, so `doctor` can print its answer and then hang at exit. Either call `process.exit` after flushing output in the CLI entry, or `unref`-friendly design: for `pass` kill the child on timeout, for keyring accept the call keeps running and exit explicitly. Add a test or a manual item for "doctor returns within 6 seconds with a locked keyring" (M4 covers the message but not the exit).
- Selection runs asynchronously, but `ProgramDeps.createSessionStore(config)` and `createGateway` take or return a sync `SessionStore`. The plan says selection is memoised. Make `SessionStore` creation lazy: the first `load` triggers selection. State this, otherwise 3.4 will force an async signature change across `program.ts`, `remoteLib.ts` and every test fake.
- An explicit `passEntryName` (config or `ALEXACTL_PASS_ENTRY_NAME`) is a strong signal the user wants pass. In `auto` on a fresh install with no entry yet, the plan silently picks file. Rule: in `auto`, if `passEntryName` was set explicitly and `pass` is available, prefer pass for the first login. At least print the chosen backend in `login` output (one stderr line) so no one finds out in doctor weeks later.
- `auto` with `session.enc` present always wins over pass, even if `session.enc` is stale or undecryptable and a valid pass entry exists. Today that user would have a working session. The error path (AuthExpiredError, "run login") is correct for tamper, but for "key missing and a pass entry exists" the message should mention the pass entry. Low cost to add.
- `SecretStore` interface is otherwise right: small, async, `probe()` with no secret in `detail`. Keep `KeyProvider` separate from `SecretStore`. Optional additions: `exists(): Promise<boolean>` so selection does not hardcode `fs.existsSync` for the file and a pass probe for pass. Fine to skip.
- Doctor: `DoctorContext.store` stays `SessionStore` with an optional `selection()` that must be allowed to be async because the memoised selection is.

### F6. pass compatibility and migration safety

- The plan changes the pass entry from pretty JSON to compact JSON on every save. That is gratuitous: it is the only change that touches existing users' data with no benefit to them, and "readers of the entry that parse JSON are unaffected" is an assumption about unknown scripts. Keep `JSON.stringify(payload, null, 2)` for `PassSecretStore` so the legacy path is byte for byte unchanged. Compact output is a file store detail.
- `session migrate` order (read pass, write file, read back, compare, then optional remove) is right. Additions: compare by parsed deep equality, not string equality, because compact versus pretty differ. Create the key before reading the pass entry, so a keyring failure aborts before any write. Refuse to run if `session.enc` already exists unless `--overwrite` is given; otherwise migrate silently replaces a newer file-store session with an older pass one.
- `--remove-source` runs `pass rm -f`. That is irreversible in practice (pass git history may retain an encrypted copy). It is a destructive operation outside the gateway, the OPERATIONS registry and the single consent decorator. The plan says "not an Amazon operation", which is true, but safety.md's claim that "the registry makes the compiler reject an unclassified operation" is about Amazon writes only, and the doc should say local destructive commands are a second class guarded by their own `--yes`. Because agents can supply `--yes`, require `--confirm <entry name>` for `--remove-source`, matching the delete convention. Add a test that `session` commands never construct a gateway.
- Windows has no pass: `PassSecretStore` refuses on win32, good. Doctor on Linux with `pass` should not be a `warn` forever (see change 8).
- Reverse migration (question 7): agree, one way only.

### F7. Proxy bind default (D6)

- Loopback default: correct, and verified safe against Host matching as long as the printed URL uses `127.0.0.1` and `proxyOwnIp` is set to the same string. The plan does that.
- `--lan` binding `0.0.0.0` is wider than necessary. `proxyListenBind` can be the single address that is also `proxyOwnIp`. The browser must use that IP anyway (Host match), so binding anything else buys nothing and exposes the proxy on Docker, VPN and every other interface. Required: with `--lan`, bind to the chosen address, not `0.0.0.0`. Fail with a clear message if `proxyOwnIp` is not an address of this host (the listen error surfaces as `EADDRNOTAVAIL`; check the handler turns it into a message and that the promise rejects, because `startLoginProxy` currently only settles from the cookie callback).
- Treat loopback as the whole of `127.0.0.0/8` and `::1` when deciding whether `proxyOwnIp` needs `--lan`. IPv6 `proxyOwnIp` has Host form `[::1]:3350`, which the string compare would not match with a bare `::1`. Reject IPv6 for `proxyOwnIp` with a clear message unless bracketed form is tested.
- Port squatting: on a shared host another local user can bind 3350 first (127.0.0.1 or, today, 0.0.0.0) and serve a lookalike page to the victim's browser. That risk exists today and loopback does not remove it. Handle `EADDRINUSE` as a hard failure with a message, and consider `proxyPort` 0 (random) as an option. Do not claim loopback makes the login multi-user safe.
- Cleartext warning: with the default, credentials cross only the loopback interface, so "cleartext on the LAN" in safety.md's Login credentials row becomes true only under `--lan`. Update the row accordingly. The "no timeout" residual stays until the todo item is done; loopback reduces exposure but does not remove it.
- Existing users who set `ALEXACTL_PROXY_OWN_IP` deliberately will hit the new error. The hint is good; make the message include the exact flag.

### F8. Windows directory choice

`%LOCALAPPDATA%\alexactl` is the right call, for the reason the plan gives (roaming would deliver an undecryptable `session.enc` and spread local audit evidence). Additional points: validate `LOCALAPPDATA` is non-empty and absolute, fall back to `<home>\AppData\Local` otherwise; do not follow Known Folder Move redirection assumptions for AppData, it is not redirected by OneDrive KFM. The plan's claim that "everything else lives under the user's own profile" relies on default ACLs on `%LOCALAPPDATA%` (user, SYSTEM, Administrators). That is true by default but unverified here; keep the doctor note, and add that snapshots and the routines export contain spoken text and serials in plaintext, protected only by profile ACLs on Windows. If `ALEXACTL_CONFIG_DIR` points outside the profile on Windows (for example `C:\tools`), default ACLs may be wider; doctor should warn when the config dir on win32 is not under the home dir.

### F9. Does anything weaken the existing safety model?

- Secrets: yes, in the sense that the default for new installs moves from GPG (passphrase gated by agent policy) to a keyring item that is unlocked for the login session. The disk and backup theft defence is unchanged; the same-user malware position is slightly worse than pass with a strict cache TTL, and equal to pass with a long TTL. This is a defensible tradeoff but must be written down, not hidden. Also `safety.md` currently says "The only store is the pass entry"; every sentence in the Secrets section needs rewriting.
- Consent: new local commands (`session migrate`, `keygen`, `remove`) sit outside the consent decorator. See F6.
- Logging and redaction: new error messages must not include `kid`, env var values, key lengths on failure beyond "wrong length", or ciphertext. The plan asserts this in 3.2 tests; also assert it for keyring error messages (library errors can embed account names, which is fine, but not values) and add the new env var names to the redactor key list so a verbose `-v` environment dump or a thrown error with `process.env` never prints them. The plan scopes redactor gaps out; this one is new surface created by this work and should be in.
- Proxy: strengthens safety (loopback default). Positive.
- Dry run: `persistSession` false must also suppress the first key creation. A `--dry-run` that creates a keyring item would break the "dry run changes nothing" promise. `createKey` must only be reachable from `login` and `migrate`. Add a test.
- Agent surface: no change in kind, but docs should say the key must not be in an agent's environment.

## Required changes (full list, numbered)

1. Key lifecycle (F1): `createKey` is create-if-absent with read-back, in-process serialisation, `getKey` null only for "no entry", first-write order key then file, `remove` defined as file only, dry run never creates a key.
2. Envelope (F2): add cleartext `kid`, AAD bound to `v`, `alg` and `kid`, explicit tag length, unknown `v` fails closed with a different message than a tag failure, size and field validation.
3. Timeouts (F5): no timeout on real `pass show` or `insert`; presence probe that does not decrypt; select once with no double decrypt; kill the child on timeout; explicit exit so a hung native keyring call does not hold the process; use `AsyncEntry`.
4. Proxy (F7): `--lan` binds the single chosen address, document and message that the URL must be exactly the printed host and port, close 4.2 with the verified rule, SSH forward must keep port equal to `proxyPort`, handle `EADDRINUSE` and `EADDRNOTAVAIL`.
5. Keep the pass entry format byte identical (pretty JSON). Compact JSON only for the file store.
6. Migration (F6): deep equal verify, key first, refuse existing `session.enc` without `--overwrite`, `--remove-source` requires `--confirm <entry>`, add a test that session commands never use the gateway.
7. Add `alexactl session keygen --out <file>` (0600, exclusive, no stdout) for headless users, and `session remove` or drop `SecretStore.remove`.
8. Doctor and docs wording: legacy pass is `info`, not `warn`, with the same-user comparison stated; doctor warns for key file under config dir, group or world readable key file, env key shadowing keyring, win32 config dir outside the profile.
9. Safety documentation: add the threat table above, state zeroization is out of scope, rewrite the Secrets section and the Login credentials row, add macOS "node is the trusted app" as UNVERIFIED and M5 item.
10. Selection (F5): lazy store creation so `ProgramDeps` keeps a sync signature, explicit `passEntryName` prefers pass on first login, print the chosen backend at login, mention a present pass entry when `session.enc` is undecryptable.
11. Redactor: add the new env var names and `kid`-free error guarantees to the plan scope even though the broader redactor gaps stay out.
12. Paths: validate env derived paths are absolute and non empty (Phase 2).

## Top 5 required changes

1. Fix the key lifecycle: create-if-absent with read-back, null only for "no entry", locked or failing keyring must throw, key written before the file, dry run never creates a key (change 1).
2. Rework the envelope: cleartext `kid`, AAD over `v`, `alg` and `kid`, fail closed on unknown `v` with its own message (change 2).
3. Drop the 5 second timeout from real `pass` and keyring operations, use `AsyncEntry`, select once, make the CLI exit even if a native call hangs (change 3).
4. Proxy: bind `--lan` to the one address named in `proxyOwnIp`, and document the exact Host match rule (127.0.0.1, same port, no `localhost`, SSH forward on the same port), verified in `lib/proxy.js:233,280,459,481` (change 4).
5. Keep the pass format unchanged, and put consent plus a verify-first order on `session migrate`: `--remove-source` needs `--confirm`, refuse to overwrite an existing `session.enc` (changes 5 and 6).

## Risks not in the plan

- A silent key replacement after a transient keyring failure, orphaning `session.enc` and leaving extra registered devices in the Amazon account (F1).
- Legitimate `pass` users broken by the 5 second timeout during pinentry (F5). This is a regression of the one path the plan promises to leave untouched.
- Doctor hanging at exit after a timed out native call (F5).
- Stale `ALEXACTL_SESSION_KEY` in a shell profile causing a login that overwrites a good session file (F4).
- macOS keychain ACL trusting the `node` binary, so any Node program the user runs may read the key silently (F-threat table, UNVERIFIED).
- The SSH tunnel recipe failing on a busy local port because of Host string matching (F7).
- `--lan` exposing the cleartext login proxy on Docker and VPN interfaces through `0.0.0.0` (F7).
- Port squatting by another local user during login on shared hosts, unchanged by loopback (F7).
- `session migrate` replacing a newer file session with an older pass session, and `--remove-source` being run by an agent that was handed `--yes` (F6).
- A shared single keyring item for all config dirs, so `remove` or a key reset on one profile breaks others (F1).
- Concurrent background refresh saves across processes leaving an older rotated token on disk (F1, existing behaviour, now documented).
- Docs that over-promise: "no plaintext secret on disk" is false when the key file sits beside the ciphertext, and memory zeroization cannot be promised in Node (F3, F4).

## Confidence and what would change my mind

High confidence on the Host matching findings (read from source) and on the lifecycle and timeout findings (follow from the plan's own text). Medium on keyring behaviour per OS (README read, nothing run; macOS ACL behaviour and Windows persistence flag are UNVERIFIED). If the real session turns out to fit comfortably in a Windows credential blob (M6), the simpler "store the session directly on macOS and Linux" fallback in the plan's steelman becomes attractive for same-user parity, but it would not remove the need for the file store on headless Linux, so I would still keep this design.
