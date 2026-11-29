# Safety

alexactl can rename devices, speak on speakers, delete smart home devices, groups and routines, and run routines on a real Amazon account, through a private API nobody documents. This page says what the tool defends against, what it does not, and how to test it without hurting anything.

## Threat model

| Risk | Defence in code | Residual risk |
|---|---|---|
| Wrong target deleted | Deletes need `--yes` and `--confirm <exact id>`. Device delete accepts only the endpoint id that `inventory` prints and refuses applianceIds, Echo devices and Amazon-registered endpoints. One target per call. Groups and member ids are checked against a fresh read. | An endpoint id of the wrong but valid device still goes through. |
| A write that does nothing, reported as success | The result is re-read twice (immediately and after `verifyDelayMs`). A 200 or a `{"success":true}` is never evidence. A GraphQL `errors` list is a failure. | A change that reverts later (Amazon has been reported to restore deleted skill devices) can pass both reads. |
| Duplicated write | Writes are never retried by alexactl, and every non-GET request sets `isRetry` so alexa-remote2 does not replay it. A routine create is never retried. | A lost answer after a successful write leaves the outcome unknown. The audit log records `error` and the hint says to check a list command. |
| Lossy edit or delete | A snapshot of the target is written before every delete, group member change and routine edit. No snapshot, no write. | A snapshot is a record, not a restore. Recreated objects get new ids and references are not restored. |
| Group damage | ADD and REMOVE go one id per call. `replace` refuses to drop any current member, Echo members included, without `--allow-removal`. Members must be endpoint ids that a fresh read knows. A group read from the legacy phoenix route is never changed. | A half-done multi-id change is reported with how far it got, and the group must be checked. |
| Untrusted routine import | Import and edit accept only alexactl's own export format. Imports are created `DISABLED`. A name that exists is refused without `--allow-duplicate`. Actions whose type or payload matches a lock, door, garage, gate, security, disarm, arm, siren or camera keyword are refused without `--allow-sensitive`. | The keyword scan is crude. It errs towards refusing, but it can miss an action phrased another way. Read the file before importing. |
| Consent bypass | `--yes` is the only consent. `dryRun: false` is not consent. `--dry-run` beats `--yes`. The guard is one function in one decorator, and the registry makes the compiler reject an unclassified operation. | An AI agent or script can add `--yes --confirm <id>` as easily as a human. The confirm flag forces the target to be named twice and the audit log records it. It does not prove a human decided. |
| Secrets leaking | See below. | |
| Login credentials | alexactl never receives the email, password or OTP. alexa-cookie2 runs with `proxyOnly`. | The proxy listens on all interfaces over plain HTTP with no timeout (see todo). The password and OTP cross the LAN in cleartext between your browser and the proxy. |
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

- The only store is the `pass` entry (default `alexactl/session`), GPG encrypted. The tool passes it to `pass insert -m -f` over stdin and reads it from `pass show` over stdout, never via argv or the environment, and runs `pass` without a shell.
- `login check` prints presence and capture time only. Nothing prints the session.
- `pass insert -f` overwrites with no previous copy. Rely on the pass git history if you use one. Any process running as your user can run `pass show` while gpg-agent has the key cached, so the protection is against disk and backup theft, not local malware. The entry name is visible in a pushed pass repository even though the content is encrypted.
- To revoke a session, deregister the device named `deviceAppName` (default `alexactl`) in the Amazon account's device list. Repeated fresh logins register extra devices, so clean them up there.
- Snapshots, the routines export and the audit log are written with mode 0600, in a 0700 directory for snapshots and the audit log. They can hold device serials, routine contents and spoken text (snapshots and exports do; the audit log does not).

### Redaction

The logger (pino, to stderr) redacts these keys at the top level and up to two levels deep, plus under `headers`: `cookie`, `localCookie`, `csrf`, `refreshToken`, `macDms`, `authorization`, `x-amzn-csrf`, `adp_token`, `device_private_key`. The default level is `warn`. The logging decorator logs the operation name, outcome and duration, never arguments. alexa-remote2 and alexa-cookie2 have their loggers silenced.

Known gaps, tracked in todo.md: the key list has no `refresh_token`, `access_token`, `Set-Cookie`, or `Atna|` and `Atnr|` token patterns. Error messages printed by the top-level handler are not passed through the redactor. Dry run output prints full request bodies. Scrub any raw API response before saving it as a fixture.

## Experimental operations

These reach Amazon through request shapes taken from other projects' source. They have only ever run against an offline simulator. They may fail, do nothing, or behave unexpectedly. Each prints an `EXPERIMENTAL` line on stderr when it runs, and `doctor` lists them.

| Command | Operation | Request |
|---|---|---|
| `delete-smarthome-device` | `forgetEndpoint` | GraphQL `forgetEndpoint` on `/nexus/v1/graphql` with the endpoint id |
| `groups create` | `createGroup` | GraphQL `createDeviceGroup` |
| `groups set-members` | `setGroupMembers` | GraphQL `updateDeviceGroup`, ADD or REMOVE one id per call, REPLACE only on request |
| `groups delete` | `deleteGroup` | GraphQL `deleteDeviceGroup` |
| `routines import` | `saveRoutine` | POST `/api/behaviors/automations` after a validate call per action |
| `routines edit` | `saveRoutine` | PUT `/api/behaviors/automations/<id>` after a validate call per action |
| `routines delete` | `deleteRoutine` | DELETE `/api/behaviors/automations/<id>` |

Also unverified: the `Routines-Version` header value `3.0.264101`, the sensitive keyword list, the reachability shape (smart home reachability is `unknown` for every device today), and the whole routine converter against Amazon. The non-experimental commands use alexa-remote2 methods that other projects exercise daily, but they have not been run from this repository against a live account either.

## Safe order for live tests

From the safety review (docs/decisions/fix-review-safety.md). Run each step only when the previous one is clean, on a secondary account for the writes. Stop everything on a CAPTCHA, a burst of 403s, or an Amazon security email. Keep the 600 ms spacing for reads, leave several seconds between writes, cap writes per run at a small number, and never loop a write.

1. Offline gate: `npm run typecheck`, `npm run lint`, `npm test`. Dry-run guarantees, snapshot, audit and the region check are covered offline.
2. `alexactl login` once on the dedicated account, then `login check`. If you change the login User-Agent default, this is the one login that tests it.
3. Read only: `doctor --online`, `inventory`, `groups list`, `routines list`. Record scrubbed baselines and replace the UNVERIFIED fixtures. Compare against what you know about your devices.
4. `inventory stale`, read only. Check every flagged row by hand.
5. `routines export` of real routines (read only on Amazon), check which are convertible. The converter needs real exports from the real account, not the secondary one.
6. Non-experimental writes: `rename-device` on a throwaway device name, then rename it back. Then settings (volume, DND) on one device.
7. Groups on a throwaway: `groups create` with one sacrificial virtual device, verify, `set-members` add, remove, then `groups delete`, verifying each step by re-read. Only then touch a real group, starting with a no-op `replace` of its current membership to prove Echo members carry through.
8. Routines writes: import a harmless routine (it arrives DISABLED), list it, `routines edit` its name, `routines delete` it. Then clone a real routine under a new name, edit the clone, delete the clone. Never edit or delete an original until a clone has round-tripped.
9. `delete-smarthome-device` last: forget one sacrificial endpoint (for example a virtual switch from the Home Assistant skill, which can be rediscovered). Verify immediately, after the delay and after a rediscovery cycle, and note whether Amazon restores it. Only then consider one real stale device, with a snapshot and with removal at the source for native devices.
10. Routines that trigger real actions (`routines trigger`, anything with locks or doors) are tested last and only with the device and routine you intend to run.

A secondary account has its own devices and routines. Tests there prove the call shapes, not behavior against your real devices.
