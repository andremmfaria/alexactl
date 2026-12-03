# Architecture, as built

alexactl is a short-lived CLI process. It loads config, opens a stored session (an encrypted file, or the legacy `pass` entry), builds a gateway, runs one command against it, and exits. All Amazon access goes through one interface, `AlexaGateway`, wrapped in policy decorators. Commands never see alexa-remote2, HTTP, or Amazon response shapes.

## Layers

```
src/index.ts               thin entry with shebang, calls main(process.argv) and exitWhenFlushed() from cli/main.ts
src/cli/                   commander wiring, commands, renderer
src/domain/                pure rules (no I/O)
src/gateway/               facade composition, decorators, adapters, wire schemas, client barrel and bridge
lib/alexa-client/          generated Alexa client library (npm workspace), imported only by src/gateway/client
src/session/               secret stores, key providers, session store, session import, login proxy
src/utils/                 types, errors, config, paths, private file helpers, logging
src/testing/               fake gateway, stateful fake remote, file mode assertion (test helpers)
src/types/                 declare module shim for alexa-cookie2
```

The dependency rules, kept by convention and review:

- `cli` talks to `gateway`, `session` and `utils`, and to `domain` for pure helpers.
- Only `gateway/adapters/remoteLib.ts` and its sibling `remoteLibTransport.ts` import alexa-remote2. Only `session/authProxy.ts` imports alexa-cookie2. `lib/alexa-client` imports nothing from `src`, alexa-remote2 or alexa-cookie2 (an ESLint rule and a test on the built output enforce it), and alexactl imports it only through `src/gateway/client/index.ts`.
- `utils/types.ts` imports nothing from the project. It holds constants, enums as `as const` objects, interfaces, the operation registry, the region bundles and the experimental command list.
- `domain` holds pure functions only: device id and name resolution for show, delete and forget (`deviceTarget.ts`), the group list per device (`deviceGroups.ts`, `attachGroups`), the `--filter` expression engine (`filter.ts`, `compileFilter`), the Alexa app device label (`appDevices.ts`), group member planning and verification (`groupMembers.ts`), routine tree walking (`routineNodes.ts`), the sensitive-action scan (`routineSensitivity.ts`) and stale device heuristics (`staleness.ts`).

## Entry point and packaging

`src/index.ts` is the only entry. It awaits `main(process.argv)` from `cli/main.ts` and then `exitWhenFlushed()`, which waits for stdout and stderr to flush and calls `process.exit` with the recorded exit code, so a hung native call (a keyring probe) cannot keep the process alive. `main` is the one top-level handler that maps every error to a stderr line and a process exit code. Both the message and the hint pass through `redactText` first. `tsc` emits it as `dist/index.js` with the shebang intact, and the `postbuild` script marks it executable, which is what the `bin` field in package.json points at. The published package is `@andremmfaria/alexactl` on GitHub Packages and ships `dist/`, `README.md` and the reference pages under `docs/project/reference/`. Tags, CI and publishing are described in releasing.md.

## The AlexaGateway facade

`AlexaGateway` is one interface that extends four capability ports. A command, an adapter and a test fake each depend on only the port they use.

| Port | Operations |
|---|---|
| `DeviceCapability` | `listDevices`, `renameDevice`, `setVolume`, `setDoNotDisturb`, `speak` (mode `speak` or `announce`), `forgetEndpoint`, `deregisterDevice` |
| `SmartHomeCapability` | `listGroups`, `createGroup`, `setGroupMembers`, `deleteGroup` |
| `RoutineCapability` | `listRoutines`, `getRoutine`, `triggerRoutine`, `saveRoutine` (create without id, full replace with id), `deleteRoutine` |
| `NotificationCapability` | `listAlarmsAndTimers`, `createNotification`, `deleteNotification` |

Every write returns `WriteOutcome<T>`, a discriminated union: `{ applied: true, result }` or `{ applied: false, reason, preview }`. A skipped write is a value, not an exception, so the renderer cannot print "applied" for something that did not happen. `reason` is one of `dry_run`, `destructive_needs_yes`, `destructive_needs_confirm`. `preview` is the list of requests the adapter would send.

### The operation registry

`OPERATIONS` in `src/utils/types.ts` has one row per gateway method with its `kind` (`read`, `write`, `destructive`) and optional `verify`, `experimental` and `snapshot` fields. It is declared `as const satisfies Record<keyof AlexaGateway, OperationMeta>`, so adding a gateway method without classifying it fails the typecheck. That is how a new operation cannot skip the write guard.

Current classification:

| Kind | Operations |
|---|---|
| read | `listDevices`, `listGroups`, `listRoutines`, `getRoutine`, `listAlarmsAndTimers` |
| write | `renameDevice`, `setVolume`, `setDoNotDisturb`, `speak`, `triggerRoutine`, `createNotification`, `createGroup`, `setGroupMembers`, `saveRoutine` |
| destructive | `forgetEndpoint`, `deregisterDevice`, `deleteGroup`, `deleteRoutine`, `deleteNotification` |

Verifiers: `forgetEndpoint` and `deregisterDevice` (device absent), `createGroup` and `setGroupMembers` (group membership), `deleteGroup` (group absent), `saveRoutine` (routine saved with intended name and status), `deleteRoutine` (routine absent), `deleteNotification` (notification absent). Experimental: `forgetEndpoint`, `deregisterDevice`, `createGroup`, `setGroupMembers`, `deleteGroup`, `saveRoutine`, `deleteRoutine`. Snapshot flag on non-destructive writes: `setGroupMembers`, `saveRoutine`.

## Decorators and their order

`createGateway(config, deps)` in `src/gateway/createGateway.ts` is the composition root. Each decorator is built with `intercept(gateway, interceptor)` (`src/gateway/intercept.ts`), a Proxy that wraps exactly the keys of `OPERATIONS` with a function `(op, args, next) => Promise<unknown>`.

Outside in:

```
Logging -> Audit -> DryRunGuard -> Snapshot -> VerifyAfterDelete -> Retry (reads) -> RateLimit -> adapter
```

| Decorator | Behavior |
|---|---|
| Logging | Logs operation name, outcome and duration at debug, info or warn. Arguments are never logged. |
| Audit | For non-read ops, appends one JSON line to `audit.jsonl` when the call returned `applied: true` (`applied`), threw `VerificationFailedError` (`verification_failed`), or threw any error other than `UsageError` (`error`, with the error code). Skips are not logged. A failed audit write is reported on stderr and never turns an applied change into an error. |
| DryRunGuard | `decideWrite(flags, kind, target)`. Reads pass. No `--yes` means skip (`dry_run` for writes, `destructive_needs_yes` for destructive ops). `--dry-run` beats `--yes`. A destructive op also needs `--confirm` equal to the target id (`args[0]`). A skip returns `{ applied: false, reason, preview }` where `preview` comes from the adapter's `plan()`. |
| Snapshot | For destructive ops and ops flagged `snapshot`, collects a fresh record of the target (`COLLECTORS` in `snapshot.ts`; a `deregisterDevice` snapshot also refuses a device type code that differs from the fresh record), writes it, then calls `next()`. A routine create (no id) has nothing to record and writes no file. If no collector exists or the write fails, it throws and nothing is sent. A target that cannot be found is a `UsageError`. |
| VerifyAfterDelete (`withVerifyAfterDelete`, in `verifyAfterWrite.ts`) | After a verified op returns `applied: true`, re-reads through the layers below and checks the intended effect twice: once immediately and once after `verifyDelayMs`. A mismatch throws `VerificationFailedError`. The name says delete, but it verifies creates and edits too. |
| Retry | Reads only. Exponential backoff with jitter, `retryAttempts` tries. Never retries `AuthExpiredError`, `EndpointRetiredError`, `AmbiguousForbiddenError`, `ResponseShapeError`, `ConfigError` or `UsageError`. A `RateLimitedError` with `retryAfterMs` waits at least that long. |
| RateLimit | One serial limiter with a minimum interval of `minRequestIntervalMs`, shared by every call. |

What the order buys:

- A skipped write never reaches the snapshot, the limiter, verification or retry, so a dry run costs no quota and writes no file.
- The snapshot sits above verify so a failed snapshot stops a delete before anything is sent.
- Verification and snapshot reads go through retry and rate limit, so they are throttled like any other read.
- Writes are never retried, at any layer. A duplicated write on a real account is worse than a failed one.
- Audit sits above the guard but only records a call that actually applied or failed after being sent.

## Adapters

All three implement or sit behind the gateway and are built per process by `RemoteLibAdapter.connect`.

| Adapter | File | Role |
|---|---|---|
| `RemoteLibAdapter` | `adapters/remoteLib.ts` | Implements `AlexaGateway`. Wraps alexa-remote2 (callback style) into promises, classifies errors, parses every response with zod wire schemas, owns session refresh persistence, and exposes a `transport` and a `plan` function. |
| `GraphqlAdapter` | `adapters/graphql.ts` | `forgetEndpoint`, `createGroup`, `setGroupMembers`, `deleteGroup` against `/nexus/v1/graphql`. Depends on the `Transport` port only. |
| `BehaviorsAdapter` | `adapters/behaviors.ts` | `saveRoutine` and `deleteRoutine` against `/api/behaviors/automations` (POST, PUT, DELETE) with the `Routines-Version` header, plus a per-action validate call to `/api/behaviors/operation/validate`. Depends on the `Transport` port only. |

`RemoteLibAdapter` handles the reads and the non-experimental writes itself through alexa-remote2 methods:

| Operation | alexa-remote2 call |
|---|---|
| `listDevices` | `getDevices` and `getSmarthomeDevicesV2` together |
| `renameDevice` | `renameDevice` |
| `deregisterDevice` | raw DELETE `/api/devices/device/<serial>?deviceType=<type>`, the request behind `deleteDevice`, sent with `isRetry` so the library never replays it |
| `setVolume`, `setDoNotDisturb`, `speak` | `sendSequenceCommand` with `volume`, `deviceDoNotDisturb`, `speak` or `announcement` |
| `listGroups` | raw POST `listDeviceGroups` on `/nexus/v1/graphql`, with `getSmarthomeGroups` (phoenix) as a read-only fallback |
| `listRoutines`, `getRoutine` | `getAutomationRoutines` (`getRoutine` is a find on the list) |
| `triggerRoutine` | `executeAutomationRoutine` |
| notifications | `getNotifications`, `createNotificationObject` plus `setNotification`, `deleteNotification` |

The group read falls back to the phoenix route only when the GraphQL read fails with a response-shape, retired-endpoint or ambiguous-403 error. Every group from the fallback is tagged `source: "phoenix-legacy"`, `groups list` marks it, `doctor --online` warns, and `setGroupMembers` refuses to change one because its members are applianceIds, not endpoint ids. There is no fallback for any write.

### Transport port

`Transport.request({ method, path, body, headers, timeoutMs })` is authenticated raw HTTP to the Alexa host that reuses alexa-remote2's cookie, CSRF and User-Agent. `RemoteLibAdapter` implements it with `httpsGet`. Every non-GET request sets `isRetry: true` so alexa-remote2 does not replay it on a 503 or throttle answer. The library bridge (`RemoteLibTransport`, plan Phase 4) sets it on every request, GET included. The GraphQL and behaviors adapters test offline against a fake transport.

### Wire layer

`src/gateway/wire/` holds the zod schemas and mappers for Amazon shapes: `echoDevices.ts`, `smartHomeEndpoints.ts`, `groups.ts`, `routines.ts`, `graphqlMutations.ts`, `behaviors.ts`, `routineConvert.ts` and `shapeSummary.ts` (key names and value kinds only, used to describe a drifted shape in an error without quoting values). Schemas are tolerant (`looseObject`, minimal required fields), so a benign addition passes and structural drift becomes a `ResponseShapeError` at the boundary. GraphQL answers failures as HTTP 200 with an `errors` list, so mutation parsing treats an errors list, or a missing echoed field, as a failure.

Reachability is tri-state (`online`, `offline`, `unknown`). Smart home reachability is read from `legacyAppliance.applianceNetworkState.reachability` of the endpoints query: `REACHABLE` maps to `online`, `UNREACHABLE` to `offline` and anything else or missing to `unknown`. Only `REACHABLE` has been observed on a real account (96 of 96), so the `UNREACHABLE` mapping is an unverified guess. Neither the endpoints query nor the Echo device list carries a room or a group, so every device leaves the wire adapters with an empty `groups` array and `attachGroups` in `src/domain/deviceGroups.ts` fills it from the groups list (the domain layer does the join, it is called from `cli/commands/inventory.ts`, not from an adapter or decorator): a smart home device gets the names of the groups that list its endpoint id, and an Echo is joined to its own endpoint by serial number (the `legacyIdentifiers.dmsIdentifier` of the endpoints query, also checking the device type) before the same lookup, falling back to a group member equal to the Echo serial. Names are deduplicated and sorted; a device in no group has an empty array.

### Client library and bridge

Planned, not built yet (plan `docs/project/plans/P-001-alexa-client/implementation.md`, Phase 4 onward; this section is extended after each phase). The library `lib/alexa-client` owns generated operation documents, schemas, validators, the HTTP identity ladder and `classifyResponse`. It defines the ports `HttpTransport`, `Credentials` and `IdentityStore`. alexactl supplies `RemoteLibTransport` (over `httpsGet` and `cookieData`, `isRetry` on every request, status and headers not observable), `errorMap.ts` (`ClientError.kind` to the existing error classes), `identityStore.ts` (attempt log, verdict, 24 hour marker, `live-halt`, files 0600 in the config directory) and the barrel. The library is its own package, built in CI and published to the repository's GitHub Packages npm registry, and alexactl consumes it by subpath import; the root tarball, deb, rpm, desktop and Homebrew staging must work with the library bundled or copied rather than resolved from the registry (plan T1.5). A table of migrated families and their state (legacy default or library default, kill switch variable `ALEXACTL_LEGACY_<FAMILY>` until T11.2) is added here after the first migration.

### Routine format

`routineConvert.ts` converts between Amazon's read shape, alexactl's own versioned `PortableRoutine`, and Amazon's write shape (JSON-string payloads, `SerialNode`, `ParallelNode` and `OpaquePayloadOperationNode`). `ParallelNode` is preserved on read as a `kind: "parallel"` node, and the write shape mirrors `SerialNode`. The real top level read fields (`@type`, `type`, `owner`) are validated and then dropped, `clientAlias`, `tags`, server assigned ids (`primitiveId`, `sequenceId`, trigger `id`, `imageUrl`) and `nodeState` are dropped, and any other field that has a value is refused rather than lost, as described in [decisions/routine-read-fields.md](../../archive/decisions-legacy/routine-read-fields.md). `ROUTINES_VERSION` is `3.0.264101`, copied from another project. A routine the converter cannot write back faithfully (unknown node type, fields it would drop) is marked `convertible: false` in an export and refused on import.

## Errors

All errors extend `AlexaError`, which carries `code`, `exitCode`, `cause` and an operator `hint`. `src/cli/main.ts` prints `alexactl: <message>`, then `hint: <hint>` if present, and sets `process.exitCode`.

| Class | Code | Exit | Raised when |
|---|---|---|---|
| `AlexaError` | `UNKNOWN` | 1 | Anything unclassified. Never reported as an auth error. |
| `AuthExpiredError` | `AUTH_EXPIRED` | 2 | No stored session, a 401, or init failure naming 401, csrf or cookie. |
| `EndpointRetiredError` | `ENDPOINT_RETIRED` | 3 | A 404 with an HTML body. |
| `AmbiguousForbiddenError` | `ENDPOINT_RETIRED` | 3 | A 403 with an HTML body or session-like text, or an HTML body where JSON was expected. Never triggers a relogin or a retry. |
| `RateLimitedError` | `RATE_LIMITED` | 4 | 429 or "too many requests", including inside a GraphQL errors list. |
| `ResponseShapeError` | `RESPONSE_SHAPE` | 5 | A zod parse failed, a GraphQL errors list, or a write answered 200 with failure text. |
| `VerificationFailedError` | `VERIFICATION_FAILED` | 6 | A write reported success and the re-read disagrees. |
| `ConfigError` | `CONFIG` | 7 | Bad config, unknown region, or a stored session for a different region. |
| `KeyringError` | `CONFIG` | 7 | The OS keyring failed (locked, unreachable, access denied), as opposed to holding no key. Carries a hint to unlock it or use a key file. |
| `UsageError` | `USAGE` | 64 | Bad arguments or a refused target. |

`classifyLibError` in `remoteLib.ts` does the mapping for every call that goes through alexa-remote2 (status-less, from the message and the body). `classifyHttpFailure(status, contentType, path, cause, body)` in `utils/errors.ts` is status based and has no production caller today, only its tests. alexa-remote2 reports failures as `Error` or string messages that sometimes carry the status, and passes the raw body as the second callback argument when JSON parsing failed, so classification uses the status found in the message plus that body. Only `\b401\b` is read as auth.

## Session and auth flow

The session is a JSON document: the alexa-cookie2 registration data (`cookie`, `localCookie`, `csrf`, `refreshToken` and more) plus `capturedAt` and `region`. `SessionStore` (`sessionStore.ts`) turns it into a string and hands that to a `SecretStore`, a small port with `probe`, `get` and `set` and no `remove`. Two implementations exist. Which one a run uses is decided once per process by `selectSessionStore`, behind a lazy wrapper so `ProgramDeps.createSessionStore` stays synchronous and doctor, login and the gateway all see the same backend.

`src/session/` holds:

| File | Role |
|---|---|
| `secretStore.ts` | The `SecretStore` interface and the `Probe` and `BackendId` types. |
| `passSecretStore.ts`, `pass.ts` | The legacy backend. `pass.ts` runs the `pass` CLI with `spawn`, no shell. The secret goes to `pass insert -m -f` over stdin and comes back from `pass show` over stdout, never through argv or the environment. The stored text is pretty printed JSON, unchanged from earlier versions. Refused on Windows. |
| `fileSecretStore.ts` | The default backend. Writes `session.enc` in the config directory as a compact JSON envelope (`v`, `alg`, `kid`, `iv`, `tag`, `ct`), AES-256-GCM with a fresh IV per write, written atomically through `utils/atomicFs.ts` (unique temp file, rename, retries on Windows). The format version, algorithm and key id are bound into the authentication data. Saves in one process are queued. |
| `keyProvider.ts` | Where the 32 byte key comes from: `ALEXACTL_SESSION_KEY`, then the file in `ALEXACTL_SESSION_KEY_FILE`, then the OS keyring (service `alexactl`) through `@napi-rs/keyring`, imported lazily. `getKey` returns null only when no entry exists, and any other failure throws. `getOrCreateKey` creates and reads back, and is reachable only from the file store's `set`, `session migrate` and nothing else, so a dry run never creates a key. |
| `selectStore.ts`, `lazySessionStore.ts` | Backend selection and its memo. |
| `sessionStore.ts` | `SessionStore` on top of a `SecretStore`, with the region and capture time. |
| `sessionImport.ts`, `sessionInput.ts` | `login --session-file` and `--session-stdin`: the schema a complete session must satisfy (`localCookie`, `refreshToken`, `loginCookie` and `macDms` with `device_private_key` and `adp_token`), the refusal of a group or other readable file on Linux and macOS, and the hidden stdin prompt. |
| `authProxy.ts` | The login proxy, including the address rules. |

Selection with `secretBackend: auto`: an existing `session.enc` wins, then an existing `pass` entry (not on Windows), then `pass` when `ALEXACTL_PASS_ENTRY_NAME` is set in the environment and the `pass` command answers, and otherwise a new install uses the file store if a key source works, or fails with a list of options. `pass` and `file` set explicitly never fall back. Probes never decrypt and are limited to 5 seconds (`SELECT_PROBE_TIMEOUT_MS`), real `pass` and keyring calls have no timeout of their own because a pinentry or unlock dialog needs a human, and the CLI entry exits explicitly so a hung native call cannot keep the process alive. `doctor` adds two bounds on top: the key source probe is limited to 5 seconds and reading the stored session to 10 seconds, and a timeout is reported as a failed check, never a hang. The `doctor --online` probes (`listDevices`, `listGroups`, `listRoutines`) go through the gateway and its read decorators and map errors to a status: `drift` for `ResponseShapeError`, `auth` for `AuthExpiredError`, `rejected` for a retired endpoint or ambiguous 403, `error` for the rest. A group list served by the phoenix fallback is a warning.

Config and data paths come from `src/utils/paths.ts` (`resolvePaths`), which takes the platform, environment and home directory as inputs so every OS can be tested on any host. Files that hold private data are written through `src/utils/privateFs.ts`.

Login (`alexactl login`):

1. `resolveLoginAddress` picks the one address the proxy uses: `127.0.0.1` by default, or with `--lan` the configured `proxyOwnIp` (which must belong to this host) or else the first non internal, non link local IPv4 address. The same string is used to bind and as the Host identity, because alexa-cookie2 compares the browser's Host header with `<proxyOwnIp>:<proxyPort>` by strict string equality.
2. `startLoginProxy` runs alexa-cookie2 with `proxyOnly: true` and `setupProxy: true`, bound to that one address on `proxyPort`, never `0.0.0.0`. A listen error (port in use, address not available) rejects with a message. It never receives an email or password option.
3. The command prints `http://<ip>:<port>/`. The human signs in in their own browser. The tool never sees the credentials. The wait is bounded by `proxyTimeoutMs` (default 10 minutes): on expiry the proxy stops and login fails with a hint.
4. On a result with a `csrf`, the proxy stops, the result is saved with `region` through the session store, and the command prints the capture time. A CAPTCHA error stops the proxy and fails with an explanation. It is never solved or bypassed.

`alexactl session migrate` and `alexactl session keygen` (`src/cli/commands/session.ts`) work on the stores and key files directly. They are local commands and never construct a gateway.

Connect (every gateway command):

1. `store.load()`; no entry is `AuthExpiredError`. A session whose `region` differs from the active region is a `ConfigError` with a hint. A session without a region logs a warning.
2. alexa-remote2 `init` with `formerRegistrationData`, the region bundle, `userAgent`, `apiUserAgentPostfix`, `useWsMqtt: false` and a 12 hour cookie refresh interval.
3. On a `cookie` event, the refreshed registration data (`remote.cookieData`, not the event arguments) is saved back to the active store, keeping the recorded region. Saves are coalesced per tick, skipped when nothing was renewed, and made only when `localCookie`, `refreshToken` and `loginCookie` are all present. This happens unless `persistSession` is false. Saves are tracked and awaited by `flushSession()` before exit, and a failed save becomes an `AlexaError` with a hint.

`persistSession` is false for `--dry-run`, and for a write command given no `--yes` (a command that has a `--yes` option). A read-only command may persist a refreshed cookie, and so does `doctor --online`.

## Data flow for a write command

`alexactl groups delete G1 --yes --confirm G1`:

```mermaid
sequenceDiagram
    participant U as user
    participant P as program.ts
    participant L as Logging
    participant A as Audit
    participant D as DryRunGuard
    participant S as Snapshot
    participant V as Verify
    participant R as Retry and RateLimit
    participant X as GraphqlAdapter
    participant Z as Amazon
    U->>P: groups delete G1 --yes --confirm G1
    P->>P: load config, build flags, persistSession = true
    P->>L: gateway.deleteGroup(G1)
    L->>A: next
    A->>D: next
    D->>D: decideWrite: yes, no dry-run, confirm matches
    D->>S: next
    S->>R: listGroups (fresh read)
    R->>Z: POST listDeviceGroups
    S->>S: write snapshots/..-deleteGroup-G1.json (0600)
    S->>V: next
    V->>X: deleteGroup(G1)
    X->>Z: POST deleteDeviceGroup
    Z-->>X: 200 with data or errors
    X-->>V: applied true
    V->>R: listGroups, then again after verifyDelayMs
    R->>Z: POST listDeviceGroups
    V-->>A: applied true, or VerificationFailedError
    A->>A: append audit.jsonl line
    A-->>P: outcome
    P->>U: printOutcome, then flushSession
```

If the user omits `--yes`, `DryRunGuard` returns `{ applied: false, reason, preview }` straight away. The request preview comes from `RemoteLibAdapter.plan`, which delegates to `GraphqlAdapter.plan` or `BehaviorsAdapter.plan`. Nothing past the guard runs, nothing is written to disk, and the session is not rewritten.

Commands that need a fresh read before the gateway call (`devices delete`, `groups create`, `groups set-members`, `routines import`, `routines edit`) do it in the command layer, so a bad id is refused with a `UsageError` even in a dry run.

## CLI layer

`buildProgram(deps)` in `src/cli/program.ts` takes injected dependencies (`loadConfig`, `createLogger`, `createSessionStore`, `createGateway`, `flushSession`, `write`, `writeErr`, `setExitCode`), so tests run the whole program in-process with a fake gateway. `gatewayAction` wires each gateway command: compile a `--filter` expression first (`compileFilter` in `src/domain/filter.ts`, so a bad filter is a `UsageError` before any connection), load config, print the EXPERIMENTAL notice if the command path is in `EXPERIMENTAL_COMMANDS`, compute `persistSession`, build the gateway, run the command, flush the session. `login`, `session` and `doctor` do not use `gatewayAction`, because they must work without a session (`doctor --online` builds the gateway itself, with no write flags, and catches a connect failure as a check). `render.ts` prints human text or JSON. Notices and warnings go to stderr so `--json` stays parseable.

## Testing seams

`src/testing/fakeGateway.ts` returns a gateway where every operation records its call and answers with an empty list (reads) or an applied outcome (writes), with per-operation overrides. `src/testing/fsAssert.ts` has `expectPrivateMode` for file mode assertions that hold on Windows too. `src/testing/statefulRemote.ts` is an in-memory fake of the alexa-remote2 surface for end-to-end write path tests (`gateway/__tests__/writePaths.test.ts`). It can answer mutations in three modes: `applies`, `noop` (success with no change, the failure mode verification exists for) and `graphql-error` (HTTP 200 with an errors list).
