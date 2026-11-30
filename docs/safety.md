# Safety

alexactl can rename devices, speak on speakers, delete smart home devices, groups and routines, and run routines on a real Amazon account, through a private API nobody documents. This page says what the tool defends against, what it does not, and how to test it without hurting anything.

## Threat model

| Risk | Defence in code | Residual risk |
|---|---|---|
| Wrong target deleted | Deletes need `--yes` and `--confirm <exact id>`. `devices delete` resolves its argument through the inventory: an id or a name must match exactly one device, an ambiguous name is refused with the candidate ids, applianceIds and Amazon-registered endpoints are refused, and the route (forget or deregister) follows the kind of the record. An Echo deregistration sends the device type code of the record and the snapshot step refuses a code that differs from a fresh read. One target per call. Groups and member ids are checked against a fresh read. | An endpoint id of the wrong but valid device still goes through. |
| A write that does nothing, reported as success | The result is re-read twice (immediately and after `verifyDelayMs`). A 200 or a `{"success":true}` is never evidence. A GraphQL `errors` list is a failure. | A change that reverts later (Amazon has been reported to restore deleted skill devices) can pass both reads. |
| Duplicated write | Writes are never retried by alexactl, and every non-GET request sets `isRetry` so alexa-remote2 does not replay it. A routine create is never retried. | A lost answer after a successful write leaves the outcome unknown. The audit log records `error` and the hint says to check a list command. |
| Lossy edit or delete | A snapshot of the target is written before every delete, group member change and routine edit. No snapshot, no write. | A snapshot is a record, not a restore. Recreated objects get new ids and references are not restored. |
| Group damage | ADD and REMOVE go one id per call. `replace` refuses to drop any current member, Echo members included, without `--allow-removal`. Members must be endpoint ids that a fresh read knows. A group read from the legacy phoenix route is never changed. | A half-done multi-id change is reported with how far it got, and the group must be checked. |
| Untrusted routine import | Import and edit accept only alexactl's own export format. Imports are created `DISABLED`. A name that exists is refused without `--allow-duplicate`. Actions whose type or payload matches a lock, door, garage, gate, security, disarm, arm, siren or camera keyword are refused without `--allow-sensitive`. | The keyword scan is crude. It errs towards refusing, but it can miss an action phrased another way. Read the file before importing. |
| Consent bypass | `--yes` is the only consent. `dryRun: false` is not consent. `--dry-run` beats `--yes`. The guard is one function in one decorator, and the registry makes the compiler reject an unclassified operation. | An AI agent or script can add `--yes --confirm <id>` as easily as a human. The confirm flag forces the target to be named twice and the audit log records the applied change and its target (it does not record the flags). It does not prove a human decided. |
| Secrets leaking | See below. | |
| Login credentials | alexactl never receives the email, password or OTP. alexa-cookie2 runs with `proxyOnly`. The proxy listens on loopback (`127.0.0.1`) only, unless you pass `--lan`, and then on the one address it prints, never on all interfaces. The bind address is checked twice: `0.0.0.0`, broadcast, multicast and any non loopback address without `--lan` are refused. | The proxy stops after `proxyTimeoutMs` (default 10 minutes, `ALEXACTL_PROXY_TIMEOUT_MS`), but is open until then. Under `--lan` the password and OTP cross the LAN in cleartext between your browser and the proxy, so use `--lan` only on a trusted network. Loopback does not stop another local user on a shared host from taking the port first. |
| Amazon blocks or changes the API | Errors are classified (retired endpoint, ambiguous 403, rate limit, shape drift). `doctor --online` checks response shapes. | Amazon can change or block this API at any time. |

## Agent Terms position

In August 2026 Amazon introduced Agent Terms for automated and agentic access to its services. Whether they apply to this tool's use of the Alexa web API, and whether an agent token makes that use compliant, is unresolved. Nothing in this repository claims that using alexactl is permitted. Compliance is the account owner's responsibility.

What the tool does about it:

- API requests send alexa-remote2's own app User-Agent followed by the postfix `Agent/alexactl` (`apiUserAgentPostfix`). The login flow uses `Agent/alexactl` as its whole User-Agent (`userAgent`). Whether the login flow behaves differently with it is untested.
- The base app User-Agent is built into alexa-remote2 and cannot be removed, so requests still present the app's identity as well as the agent token.
- The rate limiter (`minRequestIntervalMs`, default 600 ms, floor 100 ms) is courtesy throttling. It is not meant to look human. alexactl adds no jitter to imitate human timing and says it is automation.
- A CAPTCHA is never solved or bypassed. Treat a CAPTCHA, a burst of 403s or an Amazon security email as a signal to stop and sign in manually through the official app.
- Use a secondary household account dedicated to automation, not the account you shop or stream with. A mistake or a revoked session then does not affect the account you actually use.
- Never type or paste your Amazon password or a one-time passcode into alexactl, into any prompt that claims to collect it on the tool's behalf, or into chat with an AI agent operating the tool. The login flow only ever needs a browser you control. See [login.md](login.md).

## Secrets

The session holds the cookie, CSRF token and refresh token. The refresh token and device registration data are closer to a device key than a password.

- There are two stores. The default is an encrypted file, `session.enc` in the config directory, written as AES-256-GCM with a random 32 byte key. The key is held in the OS keyring (Windows Credential Manager, macOS Keychain, Linux Secret Service), or supplied through `ALEXACTL_SESSION_KEY` or the file named by `ALEXACTL_SESSION_KEY_FILE`. The legacy store is the `pass` entry (default `alexactl/session`), GPG encrypted, on Linux and macOS only. An existing `pass` entry keeps working with no change and is written back in the same format.
- The deb and rpm packages default to the `pass` store: they depend on `pass` and ship `/etc/alexactl/config.json` with `secretBackend` set to `pass`. The threat model for `pass` is the one described below, and `session.enc` is not used unless a user overrides the setting (see [install.md](install.md)).
- There is no plaintext mode. If no key source is available the first save fails and writes nothing. A key file stored next to `session.enc`, or in the same backup, is equivalent to plaintext, because key and ciphertext travel together. `doctor` warns when the key file is inside the config directory or, on Linux and macOS, readable by group or others.
- The envelope carries a cleartext key id, and the format version, algorithm and key id are bound into the authentication data. A wrong key, a corrupted file and a file from a newer alexactl give three different errors, and none of them prints the key, the key id, the ciphertext or the session. The file is never deleted automatically. A lost key makes `session.enc` unreadable, and the cost is one new login. That login is expected to register one more device on the Amazon account, which has not been verified against a live account.
- The key is chosen in this order: `ALEXACTL_SESSION_KEY`, then `ALEXACTL_SESSION_KEY_FILE`, then the keyring. The environment variable is visible to other processes of your user (on Linux in `/proc/<pid>/environ`) and is inherited by child processes, so prefer the file variant, and do not put the key in an environment you hand to an AI agent. A stale variable shadows a good keyring key, which `doctor` reports as a warning.
- For `pass` the tool passes the session to `pass insert -m -f` over stdin and reads it from `pass show` over stdout, never via argv or the environment, and runs `pass` without a shell. `pass insert -f` overwrites with no previous copy. Rely on the pass git history if you use one. Any process running as your user can run `pass show` while gpg-agent has the key cached. The entry name is visible in a pushed pass repository even though the content is encrypted. A `pass` store with a passphrase protected GPG key and a short agent cache is at least as strong against same user malware as a keyring key that stays unlocked for the whole login session, so `doctor` does not treat it as a defect.
- `login check` prints presence and capture time only. Nothing prints the session, with one deliberate exception: `session export --yes` prints it so it can be moved to a machine where the proxy login cannot run (see [login.md](login.md)). That output is the whole credential in plaintext, so it is dry run by default, warns on stderr, and should go into a private file (`umask 077`) that you delete afterwards. `login --session-file` refuses a group or other readable file on Linux and macOS, and `--session-file` and `--session-stdin` take the session from a file or stdin, never from argv, so it stays out of the process list and shell history. Do not export a session in an environment an AI agent can read, and do not rely on `--yes` as proof that a human decided.
- Two alexactl processes that refresh at the same moment can both save, and the last writer wins, so an older rotated refresh token can end up on disk. This is true of both stores. Within one process the file store queues saves. If it happens, log in again.
- To revoke a session, deregister the device named `deviceAppName` (default `alexactl`) in the Amazon account's device list. Repeated fresh logins register extra devices, so clean them up there.
- Snapshots, the routines export and the audit log are written with mode 0600, in a 0700 directory for snapshots and the audit log, on Linux and macOS. They can hold device serials, routine contents and spoken text (snapshots and exports do; the audit log does not). On Windows alexactl does not change permissions: these files are plaintext and are protected only by the default access rules of your profile (`%LOCALAPPDATA%` is not shared with other users, and not roamed). `session.enc` stays encrypted there. The tool does not harden Windows ACLs, and `doctor` warns when the config directory on Windows is outside your home directory.

### Threat model for the session store

| Adversary | Protected? | Reason |
|---|---|---|
| Stolen disk, laptop image, cloud or Time Machine backup of the home directory | Yes, if the key is not in the same backup | `session.enc` is AES-GCM and the key is held outside the file, by default in the OS keyring, tied to your login. |
| A backup that also holds the key file | No | Key and ciphertext travel together, which is equivalent to plaintext. Doctor warns when the key file is inside the config directory. |
| Roaming profile or a synced config directory | Fails closed | `%LOCALAPPDATA%` is not roamed. A synced `ALEXACTL_CONFIG_DIR` delivers a file without its key, which is unreadable and never leaked. `ALEXACTL_CONFIG_DIR` must be absolute and is normalised (a trailing slash is stripped), and the keyring account is derived from that normalised path, so `/x/y` and `/x/y/` share one key. |
| Other OS users on the machine | Mostly | 0600 and 0700 on Linux and macOS, default profile access rules on Windows, and a per user keyring. Not a boundary against root or Administrator. |
| Same user malware, or a malicious npm postinstall script | No | It can read the file and ask the keyring. On macOS the keychain item names the creating binary, which is `node`, so another Node program may read it without a prompt. UNVERIFIED, manual check M5. |
| A same user process reading the environment | No | `ALEXACTL_SESSION_KEY` is visible in `/proc/<pid>/environ` and inherited by child processes. Prefer `ALEXACTL_SESSION_KEY_FILE`. |
| Memory scraping, swap, core dumps | No | Out of scope. Node cannot zeroize strings. The key buffer is zeroed on a best effort basis only, and the session text and any copy of it can remain in memory, swap or a core dump. |
| An AI agent or script with shell access | No | It can read the key file and ask the keyring exactly as you can. Do not put the key in an environment handed to an agent, and do not rely on `--yes` and `--confirm` as proof that a human decided. |
| A swapped or tampered `session.enc` | Detected | The GCM tag and key id fail. Rolling back to an older valid file is not detected, because there is no counter and the session is revocable at Amazon. |
| Another local user taking the proxy port on a shared host | Not solved | This exists today and loopback does not remove it. `EADDRINUSE` is a hard failure with a message. Do not read loopback as making login safe on a multi user host. |

### Local destructive commands

`alexactl session migrate --remove-source` deletes a `pass` entry on this machine. It is not an Amazon operation, so it does not go through the gateway, the operation registry or the audit log. Local destructive commands are a second class guarded by their own flags: a dry run by default, `--yes` to act, and `--remove-source` additionally needs `--confirm <exact entry name>`, because an agent can supply `--yes` as easily as a human. Removal runs `pass rm -f` and is effectively irreversible, although a pass git history may keep a copy. `session migrate` never overwrites an existing `session.enc` without `--overwrite`. `session keygen` never overwrites an existing key file and never prints the key. `session export` prints nothing without `--yes`.

### Redaction

The logger (pino, to stderr) redacts these keys at the top level and up to two levels deep, plus under `headers` (`REDACT_PATHS` in `src/utils/logging.ts`): `cookie`, `localCookie`, `csrf`, `refreshToken`, `macDms`, `authorization`, `x-amzn-csrf`, `adp_token`, `refresh_token`, `access_token`, `set-cookie`, `Set-Cookie`, `device_private_key`, and also `ALEXACTL_SESSION_KEY` and the `kid` field of the session envelope. The default level is `warn`. The logging decorator logs the operation name, outcome and duration, never arguments. alexa-remote2 and alexa-cookie2 have their loggers silenced.

Free text cannot use key paths, so `redactText` (same file) matches secrets by shape: `Atna|` and `Atnr|` token prefixes, `refresh_token` and `access_token` written as JSON or `key=value`, and whole `Set-Cookie` lines. The top-level handler in `src/cli/main.ts` passes both the error message and the hint through it before printing to stderr.

Known gaps: `redactText` is a pattern match, so a secret in an unrecognised shape passes. The dry run preview prints full request bodies, with no redaction. Scrub any raw API response before saving it as a fixture.

## Experimental operations

These reach Amazon through request shapes taken from other projects' source. They have only ever run against an offline simulator. They may fail, do nothing, or behave unexpectedly. Each prints an `EXPERIMENTAL` line on stderr when it runs, and `doctor` lists them.

| Command | Operation | Request |
|---|---|---|
| `devices delete` (smart home device) | `forgetEndpoint` | GraphQL `forgetEndpoint` on `/nexus/v1/graphql` with the endpoint id |
| `devices delete` (Echo or app device) | `deregisterDevice` | DELETE `/api/devices/device/<serial>?deviceType=<type>` (alexa-remote2 `deleteDevice`), type code from the device record |
| `groups create` | `createGroup` | GraphQL `createDeviceGroup` |
| `groups set-members` | `setGroupMembers` | GraphQL `updateDeviceGroup`, ADD or REMOVE one id per call, REPLACE only on request |
| `groups delete` | `deleteGroup` | GraphQL `deleteDeviceGroup` |
| `routines import` | `saveRoutine` | POST `/api/behaviors/automations` after a validate call per action |
| `routines edit` | `saveRoutine` | PUT `/api/behaviors/automations/<id>` after a validate call per action |
| `routines delete` | `deleteRoutine` | DELETE `/api/behaviors/automations/<id>` |

`settings alarms-timers delete` (`deleteNotification`) is destructive, so it needs `--yes` and `--confirm <id>`, takes a snapshot and is verified by re-read, but it is not marked experimental: it uses the alexa-remote2 `deleteNotification` method.

Also unverified: the `Routines-Version` header value `3.0.264101` (the recordings hold no headers; reads do not send it, see [research/routine-recordings.md](research/routine-recordings.md)), the sensitive keyword list (checked against the 12 recorded routines: none flagged, but the real smart home action names only an opaque endpoint id, so a lock targeted by `turnOn` or `turnOff` is invisible to it), the `ParallelNode` write shape, the offline side of reachability (smart home reachability is read from `legacyAppliance.applianceNetworkState.reachability`; only `REACHABLE` was observed on one real account, and the `UNREACHABLE` mapping is a guess), and the whole routine converter against Amazon. The non-experimental commands use alexa-remote2 methods that other projects exercise daily, but their writes have not been run from this repository against a live account either. Only the read commands (`doctor --online`, `inventory`, `groups list`, `routines list`) have been checked live, on one amazon.co.uk account on 2026-11-30 (see [todo.md](todo.md)).

## Group integrity scan

`groups check` is read-only: it needs no `--yes`, makes only the groups and device inventory reads, and has no write path. It exits 1 when it finds a dangling, duplicate or unresolved member or an empty group, so scripts can gate on it. `--probe` never sends a request today, because no read-only by-id endpoint read is derivable from existing code with reasonable confidence; each dangling member is reported as `unsupported` instead of guessing a request shape. A dangling member can be an orphan left behind by a deleted or third party device, or an inventory read that was cut short, so check the result before changing a group; the scan never removes anything.

## Safe order for live tests

From the safety review (docs/decisions/fix-review-safety.md). Run each step only when the previous one is clean, on a secondary account for the writes. Stop everything on a CAPTCHA, a burst of 403s, or an Amazon security email. Keep the 600 ms spacing for reads, leave several seconds between writes, cap writes per run at a small number, and never loop a write.

1. Offline gate: `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, then `npm run build` and `npm run test:e2e` (the mocked Amazon end to end tests). Dry-run guarantees, snapshot, audit and the region check are covered offline.
2. `alexactl login` once on the dedicated account, then `login check`. If you change the login User-Agent default, this is the one login that tests it.
3. Read only: `doctor --online`, `inventory`, `groups list`, `groups check`, `routines list`. Record scrubbed baselines and replace the UNVERIFIED fixtures. Compare against what you know about your devices.
4. `inventory stale`, read only. Check every flagged row by hand.
5. `routines export` of real routines (read only on Amazon), check which are convertible. The converter needs real exports from the real account, not the secondary one.
6. Non-experimental writes: `devices rename` on a throwaway device name, then rename it back. Then settings (volume, DND) on one device.
7. Groups on a throwaway: `groups create` with one sacrificial virtual device, verify, `set-members` add, remove, then `groups delete`, verifying each step by re-read. Only then touch a real group, starting with a no-op `replace` of its current membership to prove Echo members carry through.
8. Routines writes: import a harmless routine (it arrives DISABLED), list it, `routines edit` its name, `routines delete` it. Then clone a real routine under a new name, edit the clone, delete the clone. Never edit or delete an original until a clone has round-tripped.
9. `devices delete` last: forget one sacrificial endpoint (for example a virtual switch from the Home Assistant skill, which can be rediscovered). Verify immediately, after the delay and after a rediscovery cycle, and note whether Amazon restores it. Only then consider one real stale device, with a snapshot and with removal at the source for native devices.
10. Routines that trigger real actions (`routines trigger`, anything with locks or doors) are tested last and only with the device and routine you intend to run.

A secondary account has its own devices and routines. Tests there prove the call shapes, not behavior against your real devices.
