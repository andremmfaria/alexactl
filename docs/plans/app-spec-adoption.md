# Plan: adopting the app-derived API spec in alexactl

Status: superseded in part by docs/plans/alexa-client-implementation.md (see its section "What this plan replaces"). Items it marks REPLACED no longer apply, namely D5, D6, D10, the "no user agent" rules and the task ids T1.x to T7.x. Kept as the record of the first analysis. Date: 2026-12-01. Author role: Thinker. Executor: Craftsman. Inputs: `docs/research/alexa-app-api-spec.md` (sections 1 to 11, appendices skimmed), `docs/research/alexa-api-sources.md`, `docs/research/alexa-api-fixes.md`, `docs/todo.md`, `docs/safety.md`, `docs/decisions/`, `docs/plans/cross-platform.md` (format), and the code in `src/gateway` (facade, `Transport` and capability ports in `src/utils/types.ts`, wire schemas, adapters). Nothing in this plan has been run and no Amazon host was contacted. Two parallel jobs are not finished when this is written: the REST call-site tracing (`docs/research/alexa-app-rest-callsites.md`) and the APK provenance check (`docs/research/alexa-apk-provenance.md`). The call-site file did not exist when this plan was written. The provenance file appeared at the end of writing (read in full only for its verdict). Phase 0 consumes both.

Gate status (rev 1): provenance verdict is medium-high trust. The base APK is the right version and validly signed (schemes v2 and v3) by "Amazon Services LLC", and its certificate SHA-1 equals an independent public listing of an older Alexa APK. The comparison with APKMirror's own fingerprint could not be made (Cloudflare), so it is not a full match. Effect on this plan: Phases 1 to 4 (reads, validate probe) are not gated; Phase 5 on needs the owner to accept "medium-high, not fully verified", or T0.1 to close the APKMirror comparison. The call-site report is still pending and gates only T4.1 and T6.2 details.

## Objective

Decide which claims of the app-derived spec alexactl adopts, in what order, how each is verified live without hurting the owner's account, and which `docs/todo.md` items that closes. Success is measured by the acceptance criteria per task and by the final criteria at the end.

## Evidence rule for this plan

The spec is derived from an APKPure copy whose signing certificate is unverified, and every claim in it is static: a string was seen in a binary, nothing was sent. In this plan every spec claim is treated as CONFIRMED-static-not-live until a live read on the owner's amazon.co.uk account says otherwise. The spec itself says its GraphQL text in section 6 is "paraphrased to the minimal selection set", so the documents there are a starting point, not verbatim Amazon text, and the variable types differ between documents (`EndpointId!` in one, `String!` in another). A live answer outranks the spec. Each task records what was verified, on which date and marketplace, in a new results log (task T2.6), so later readers can tell static from live.

## Goals

- A real `groups check --probe`: a dangling group member is confirmed present, absent or unknown by a by-id read, never guessed.
- Per-device state for smart home devices (`devices show --state`), including the app's own online signal.
- A reversible removal path (`setEndpointEnablement`) next to the irreversible ones, if and only if its request shape is confirmed.
- A verified answer to the open questions that block the experimental commands: `deregisterEndpoint` versus the REST deregistration for Echo entries, and the `Routines-Version` value.
- Every new GraphQL document lives in the wire layer behind the existing `Transport` port, with tolerant zod schemas and recorded redacted fixtures.

## Non-goals

- Device control through `setEndpointFeatures` (turn on, lock, set brightness). alexactl has no control command today and a control write can open a lock or a garage door. Deferred, see D5 and the last phase.
- Persisted query hashes, query batching, subscriptions and the second GraphQL endpoint `/api/profile/graphql`. The plain `{query, variables}` POST that works live stays.
- Switching the registration identity (device type `A2TF17PFR55MTB`, Android user agent, MAP user agent). See D6.
- Replacing alexa-cookie2 or alexa-remote2 for login, session refresh, Echo reads, routines reads and notifications.
- Homes, premises, favorites, scenes, setup flows, Matter and Thread, camera snapshots, the 893 REST paths of Appendix A.
- Any edit to `docs/todo.md` or to the spec. Section "Todo changes" lists what the orchestrator should change after the live checks.

## Challenges to the spec and to the brief

1. "setEndpointFeatures as the replacement for the 403-prone state path" rests on a false premise for alexactl. alexactl never calls `/api/phoenix/state` (todo, `alexa-api-fixes.md` section 5, the correctness review fix 9). Nothing is broken, so nothing is replaced. The GraphQL state read is a new capability (`--state`), and `setEndpointFeatures` is a new write capability. Treating the first as a migration and the second as a prerequisite would pull a control write into a read-only feature.
2. "Behind a feature flag" (spec section 8) adds a config key that has to be tested, documented and later removed. The existing guard already fits: `--state` is opt-in per call, and a new gateway operation can be `experimental: true` in `OPERATIONS` until a live pass. No config flag.
3. The spec's reading of `deregisterEndpoint` (first party removal) against `forgetEndpoint` (third party removal) is INFERRED from names only. alexactl already treats `allowDmsBackedEndpoint` and the REST path `/api/devices/device/<serial>` as live questions. The path exists in the app as a string with no method. Nothing static settles which of the three removes an Echo registration.
4. The Android constants are not alexactl's constants. The owner's stored session was registered through alexa-cookie2 with the iOS identity and works live (reads checked 2026-11-30 and again on 0.3.0). Mixing an Android user agent with an iOS registration is a new variable, not a fix.
5. A by-id read has two candidate documents, not one: `endpoint(id: String!)` (singular, one request per id) and `listEndpoints(listEndpointsInput: { endpointIds, includeHouseholdDevices })` (batched). The second also carries `includeHouseholdDevices`, which the inventory query alexa-remote2 sends does not. The group member that broke the Portal TV page (`amzn1.alexa.endpoint.<redacted>`) may belong to a household device that the inventory cannot see. That is the best lead for the todo item, better than `getFireTVEntities`, whose name does not occur in the app at all (spec section 1).
6. Reachability: the spec says the app reads the `Reachability` feature and not `applianceNetworkState`. That does not say `applianceNetworkState` is wrong. Only `REACHABLE` was ever observed (96 of 96 endpoints). Both fields can agree on a healthy account for years. Adding a second source does not by itself verify the `UNREACHABLE` mapping.
7. Provenance weakens only part of the spec. A GraphQL document that alexactl writes itself and sends to Amazon is verified by Amazon's answer, whatever the APK was. What a doubtful APK can mislead is the choice of what to try. So provenance gates the writes (Phase 5 on), not the read-only probes.

## Decisions (ADR format)

Status: proposed. Context: the spec offers about a dozen changes. Their evidence is static, they differ in blast radius from a read to a registration change, and alexactl's safety model orders live tests by that radius. The table gives the verdict; the alternatives list says why the others lost.

| ID | Change | Verdict | Phase |
|---|---|---|---|
| D1 | By-id endpoint read for `groups check --probe` | Adopt first. Document: `listEndpoints` with `endpointIds` and `includeHouseholdDevices`, singular `endpoint(id:)` as fallback. | 1 to 3 |
| D2 | GraphQL state read (`endpoint(id:)` with `features` fragments) | Adopt second, opt-in `devices show --state`. Properties read as tolerant strings, never enums. | 1 to 3 |
| D3 | `Reachability` feature versus `applianceNetworkState` | Read both, show both in `--state`, keep `applianceNetworkState` as the inventory source until a disagreement or an `UNREACHABLE` is observed. | 2, 3, 7 |
| D4 | `setEndpointEnablement` | Adopt after the reads are verified, as a reversible alternative to delete, only with a confirmed input shape. | 5 |
| D5 | `setEndpointFeatures` (control) | Defer. Not a replacement for anything alexactl does. Needs its own plan, a sensitive-category refusal and an owner request (replaced: plan alexa-client-implementation D11 and Phase 10 design the client now and prove it live on test devices, CLI later). | after 8 |
| D6 | Android versus iOS device type and user agent | No change. Keep the iOS registration and the library user agent plus `Agent/alexactl`. No identity experiments (superseded by plan alexa-client-implementation D6: a bounded, logged ladder, reads only, gate OG-LADDER). | none |
| D7 | `deregisterEndpoint` versus `forgetEndpoint` versus REST deregistration | Evaluate, not adopt. `forgetEndpoint` stays the smart home route. One live comparison on one owner-approved stale Echo entry, existing REST route first. | 6 |
| D8 | Automations over GraphQL versus the behaviors REST API | Keep REST. One read-only probe to learn whether GraphQL `automations` covers classic routines. | 4 |
| D9 | `Routines-Version` header | Keep `3.0.264101` unless a live validate probe shows it refused or a candidate differs in behaviour. | 4 |
| D10 | In-house GraphQL layer | Yes at the document and adapter level, behind the existing `Transport`. No own HTTP stack until a trigger in Phase 7. | 1, 7 |

Alternatives considered, each ruled out by a property of this problem:

- Adopt control first because it is the only source of state in the issue 319 thread. Ruled out: alexactl has no state or control command, so the reported 403 does not touch it, and a control mutation has no non-destructive live test on a real account other than a sacrificial plug.
- Adopt `deregisterEndpoint` as the single removal path for everything. Ruled out: its semantics and its overlap with the REST route are unknown, and the two routes for smart home and Echo already exist with verification.
- Move the inventory to the app's own `CustomerSmartHome` document now, to get `Reachability` features and household devices in one read. Ruled out as a first step: it replaces the one path verified live twice (inventory, 96 endpoints) to gain two fields that the new by-id and state reads give without touching it. It stays a shadow comparison in Phase 7.
- Set up an own HTTP client first, so user agent and headers are fully controlled. Ruled out as a first step: the 403 reports (alexa_media_player 3705 and 3710) concern the identity flags of the app, and alexactl's identity works for its current reads. Replacing the stack to fix a failure that has not happened trades a known working path for a larger test surface. A trigger list is in Phase 7.
- Switch to the Android identity because the spec has first-party Android constants. Ruled out: needs a new registration (a new device on the account), ties a fabricated device profile to the account, and contradicts the self identification rule in `safety.md`.

Consequences: the first release that comes out of this plan carries two read-only features and no new write. Writes arrive only after the reads have recorded fixtures. The gateway gains operations that the compiler forces to be classified (`OPERATIONS satisfies Record<keyof AlexaGateway, ...>`).

Steelman against the whole plan: alexactl works today, the spec is static and unverified, every new endpoint adds Terms of Service exposure and a maintenance surface, and the only user-visible gain is two read commands. A smaller plan would do Phase 1 to 3 for the by-id probe and stop. This plan accepts that: Phases 4 to 7 are optional and each ends in a go or no-go the owner makes, and Phase 5 on does not start without an owner answer. Confidence that D1 and D2 work as documented: medium (the app's documents are real, variable types and enum names are not confirmed). Confidence in D4 to D9 outcomes: low, they exist to find out.

## In-house GraphQL client: what it means here

The question hides two different things.

- Level 1, a typed GraphQL layer: documents, tolerant zod schemas and small adapters. This already exists in `src/gateway/wire/graphqlMutations.ts`, `groups.ts` and `adapters/graphql.ts`, and it sends through the `Transport` port that `RemoteLibAdapter` implements with `remote.httpsGet` (the library supplies cookie, csrf header, host, base user agent and the `isRetry` guard for non-GET). The decision is to extend this level, with a separate read adapter `src/gateway/adapters/graphqlReads.ts` so the write file stays small.
- Level 2, an own HTTP transport (a `Transport` implementation that reads cookie and csrf from `remote.cookieData` and sends with undici or `fetch`). This gives full control of user agent, headers, timeouts and body handling. It also takes on cookie refresh coordination, 429 and 503 behaviour and the library's host rules. Not now. It is one class behind the same port when a trigger fires, so deferring costs nothing. Triggers: a 403 that is shown to depend on a header the library cannot set, a library upgrade that breaks `httpsGet` flags, or a need for a header on a GET.

Migration order, endpoint family by endpoint family (reads first, the verified paths last):

1. `listDeviceGroups`: already own GraphQL through `raw`. Move the call into the read adapter without changing the document (T1.2). No behaviour change.
2. By-id endpoint probe (new): D1.
3. Endpoint state (new): D2.
4. `forgetEndpoint`, group writes: already own. Unchanged. Documents gain `__typename` or echoed fields only if a live answer shows a need.
5. `setEndpointEnablement`, `deregisterEndpoint` (new, experimental): D4 and D7.
6. Inventory `endpoints(...)`: stays on `getSmarthomeDevicesV2` until a shadow comparison (T7.1) shows identical ids and a reason to move.
7. Echo devices (`getDevices` REST), routines, notifications, speak, volume, DND, login, refresh, push: remain on alexa-remote2 and alexa-cookie2.

## Live verification protocol

Applies to every change. It follows the safe order in `safety.md` (read only, then reversible writes, then a throwaway for destructive writes, then owner-agreed real deletes) and adds fixture steps.

Preconditions for any live step: the offline gate is green (`npm run typecheck`, `lint`, `format:check`, `test`, `build`, `test:e2e`); `login check` and `doctor --online` baseline on the build under test show the known counts (17 Echo, 96 smart home, 7 groups, 12 routines, group integrity ok) or the difference is understood; the run is on vermelho (the devel host has no session backend); the 600 ms request spacing is in force.

Stop at once, no retry and no variant, on a CAPTCHA, a burst of 403s (two in a row), an HTML body where JSON was expected, a `Too many requests` answer, or an Amazon security email. Do not try other user agents to get past a 403 (see risks) (superseded by plan alexa-client-implementation D6: a bounded, logged ladder, reads only, gate OG-LADDER). Report to the owner.

Per class:

| Class | Steps |
|---|---|
| Read-only document (T2.2, T2.3, T4.2) | 1. Send the document once with a fabricated but well-formed id or an empty filter, keep the raw answer in a private scratch file (0600, outside the repo). 2. Send it once with one known good id. 3. Send the real targets (dangling member ids, a sample of 3 to 10 endpoints, then the rest in chunks of 10). 4. Never loop on an error. 5. Classify every answer: data, null, GraphQL `errors`, HTTP 403, HTML. A null or an error is never read as "absent": only a clean answer that lacks the id counts, see T1.1. 6. Compare with the inventory counts. |
| Non-mutating validate (T4.1) | One validate call per candidate header value on one harmless action, secondary account if the owner has one. The validate path is believed not to persist (alexa-mcp), UNVERIFIED, so read the answer before the next call and check `routines list` afterwards for any new routine. |
| Reversible write (T5.3) | Throwaway endpoint only (a Home Assistant virtual switch, rediscoverable). Dry run first and read the planned request. Snapshot exists. One write, verify immediately and after `verifyDelayMs`, then the inverse write and verify. At most two writes per run. |
| Destructive write (T6.2) | Owner names the entry. Snapshot, `--yes` and `--confirm <id>`. One call. Verify immediately, after the delay, after a rediscovery cycle and after 24 hours. Nothing else on the account is touched in the same run. |

Fixture recording, after every successful live step:

1. Take the raw answer from the private scratch file. 2. Redact with the same rules as the 2026-11-30 recordings (ids to stable placeholders, names and free text to placeholders, no customer id, serial, MAC or address). 3. Grep the result for the real account's identifiers, `amzn1.account`, an `@`, the owner's names and real serials before it goes near the repo. 4. Save under `tests/support/fixtures/recorded/` with the date, marketplace and account type in the header of the matching `src/gateway/wire/__fixtures__/` module. 5. Replace the `UNVERIFIED` comment only on the fixture that was recorded. Write answers (enablement, deregister, forget) can only be recorded from a throwaway run, so they stay hand-written and UNVERIFIED until the Phase 5 and 6 runs pass. Raw answers and dry-run previews are never committed unredacted (`safety.md`: the dry run preview prints full request bodies with no redaction).

Results go in `docs/research/app-spec-live-verification.md` (created by T2.6): one row per claim with the label `VERIFIED-live`, `REFUTED`, `UNKNOWN` or `NOT RUN`, the date, the marketplace (amazon.co.uk), and the build.

## Phases

Effort: S under half a day, M 1 to 2 days, L 3 days, as in the cross-platform plan. Owner of every code task is Craftsman. Live steps are run by the owner or the orchestrator on vermelho, with Craftsman supplying the probe. Every commit ends with the five gates passing and uses the `(type): message` convention. No commit is made by this plan.

### Phase 0: gates and groundwork (S+S+S, no Amazon traffic)

- T0.1 S. Read `alexa-apk-provenance.md` and `alexa-app-rest-callsites.md` when they land. Record in a short "Gate status" paragraph at the top of this plan: signature matches Amazon or not; which REST methods and bodies are now known (matters for Echo deregistration `DELETE /api/devices/device`, `/api/behaviors/operation/validate`, `Routines-Version`). Acceptance: the paragraph exists and names which later tasks it unblocks or blocks. A provenance result of "does not match Amazon" blocks Phase 5 on and keeps Phases 1 to 4 (the reads) allowed, with the owner told.
- T0.2 S. Owner answers the open questions that gate Phase 2 and Phase 5 (account for writes, introspection, repository privacy). Acceptance: answers recorded in this plan under "Answers".
- T0.3 S. Baseline: on vermelho, `login check`, `doctor --online`, `groups check`, record counts. Acceptance: counts match `todo.md` or the difference is explained. Depends on nothing.

### Phase 1: wire and adapter, offline only (M+M+S+S, about 3 days)

Why first: nothing live runs without a documented request, and offline tests catch shape errors for free. No traffic.

- T1.1 M. New `src/gateway/wire/graphqlReads.ts`: documents `ENDPOINTS_BY_IDS_QUERY` (`listEndpoints(listEndpointsInput: { endpointIds: $ids, includeHouseholdDevices: true })`), `ENDPOINT_BY_ID_QUERY` (`endpoint(id: $id)`), `ENDPOINT_STATE_QUERY` (the `DevicesChannelGetEndpointState` shape of spec 6.4 reduced to `id enablement features { name instance properties { type name ... } }` with inline fragments for `Reachability`, `Power`, `Lock`, `DetectionState`, `TemperatureSensor`, `Brightness`, and no `latencyToleranceValue` variable on the first version). Tolerant zod `looseObject` schemas, every value field a nullable string or number, no enums (the enum values are not in the spec). Generalise the envelope handling of `parseMutationData` into a shared `parseGraphqlData(raw, endpoint, field)` without changing its behaviour or its tests. Parsers return a domain type `EndpointProbe` with `status: "present" | "absent" | "unknown"` where `absent` needs a clean answer (no `errors`, no HTML) that does not contain the id, and anything else is `unknown`. Hand-written fixtures in `src/gateway/wire/__fixtures__/` marked UNVERIFIED. Acceptance: unit tests for null node, missing id in a clean answer (absent), GraphQL `errors` (unknown, never absent), unknown feature type (kept, not an error), a missing `features` list, and a malformed envelope (ResponseShapeError); gates green.
- T1.2 M. Read adapter and ports. New `src/gateway/adapters/graphqlReads.ts` over `Transport` with the methods `probeEndpoints(ids)` (chunks of 10, a named constant, UNVERIFIED limit) and `getEndpointState(id)`. Add `probeEndpoints` and `getEndpointState` to `DeviceCapability` in `src/utils/types.ts`, classify both `OpKind.Read` in `OPERATIONS`, wire them in `RemoteLibAdapter`, update `src/testing/fakeGateway.ts`. Move the `listDeviceGroups` raw call into the same adapter with an unchanged document and unchanged fallback. Acceptance: adapter tests with a fake `Transport` assert the exact body (`{query, variables}`, a plain object, never an array, no `extensions`, no persisted hash), one request per call, chunking, that no non-GET `isRetry` rule is bypassed, and that `listGroups` behaves as before (existing tests pass unmodified); typecheck proves the registry is complete.
- T1.3 S. Reachability mapping next to the existing one: `reachabilityFromFeatures(features)` maps a `Reachability` feature `reachabilityStatusValue` of `REACHABLE` to online, `UNREACHABLE` to offline (case insensitive), anything else to unknown. It does not replace `reachabilityOf` in `smartHomeEndpoints.ts`. Acceptance: tests for the three outcomes and for a missing feature.
- T1.4 S. Extend the e2e network mock (`tests/support/networkMock.mjs`) so the new documents are served from fixtures and recognised as reads by the "read only command sent no write" check in `tests/support/sandbox.ts`. Acceptance: an e2e test calls the new read operations and the sandbox assertions hold.

Dependencies: none on Phase 0 for T1.1 to T1.4. Rollback: revert the commits, nothing else changed.

### Phase 2: live read-only verification and fixtures (S+S+S+S+S+S, about 2 days plus owner time)

Needs: Phase 1, T0.2, T0.3. The provenance result (T0.1) does not gate this phase.

- T2.1 M. Opt-in live probe in `tests/live/` (skipped unless the live flag is set, never in CI, consistent with the existing live tests): sends one named document with given ids and writes the raw answer to a 0600 file under the scratch directory, never the repo. A guard test fails if the document text contains `mutation`. Acceptance: skipped by default, the guard test passes, a dry listing prints the request without sending.
- T2.2 S. Run the by-id probe: fabricated id, one known good id, the Portal TV dangling id and any other dangling member from `groups check`. Acceptance: for each id a classified answer; the not-found behaviour (null node, `errors`, empty list) is written down; the result for the Portal TV id says present (household device), absent or unknown.
- T2.3 S. Run the state read on one endpoint per display category found in the recordings (a switch, a light, a sensor, a lock read only), then `Reachability` for all 96 in chunks of 10 (about ten requests). Only after a clean answer, one second probe with a `latencyToleranceValue` variable if the owner wants it. Acceptance: counts of agreement between `reachabilityStatusValue` and `applianceNetworkState.reachability`; every distinct `reachabilityStatusValue` and property shape listed; any disagreement listed by category, not by name.
- T2.4 S. Record redacted fixtures per the protocol, replace the UNVERIFIED marks on the by-id and state fixtures only. Acceptance: grep for real identifiers is clean; the unit tests and e2e tests now read the recordings.
- T2.5 S, optional, owner decision. One or two `__type(name: ...)` introspection queries (`LatencyToleranceValue`, `SetEndpointEnablementInput`, `ReachabilityStatus` if it exists). Read only. Skipped if the first answer is refused. Acceptance: either the enum and input shapes are recorded, or a note says introspection is off. One refusal ends this task, no variants.
- T2.6 S. Create `docs/research/app-spec-live-verification.md` with the claim table and fill it from T2.2 to T2.5. Acceptance: every spec claim touched by Phase 1 is `VERIFIED-live`, `REFUTED` or `UNKNOWN`, with date and build.

### Phase 3: user facing reads (M+M+S+S, about 3 days)

Needs: Phase 2 results for the document that each task uses. A task whose document was refused in Phase 2 is dropped, not shipped blind.

- T3.1 M. `groups check --probe` real. For each dangling member call `probeEndpoints` and report `present (not in inventory)`, `absent` or `unknown`, in the table and in `--json`. Exit codes stay as documented (1 on any finding). Never removes anything. Update the "unsupported" wording in `src/cli/commands/groups.ts` and `docs/safety.md` (Group integrity scan). Acceptance: tests for the three outcomes, for a probe failure that must stay `unknown`, and for an unchanged exit code; e2e uses the recorded fixture; read-only assertion holds.
- T3.2 M. `devices show <idOrName> --state` for smart home records: prints the feature list, the app's reachability and the inventory reachability side by side, both in table and `--json`. Echo records print "state is available for smart home devices only". Marked EXPERIMENTAL on stderr until T2.3 says VERIFIED-live. Acceptance: tests on recorded shapes, an unknown feature type is printed as raw name, no write path.
- T3.3 S. `doctor --online` gains one state probe check on the first smart home endpoint and one by-id probe on a known endpoint id, reporting shape drift with the existing classification. Acceptance: `doctor.test.ts` updated, the check names are stable, timeouts handled like the existing probes.
- T3.4 S. Docs: `docs/usage.md`, `docs/safety.md`, `docs/architecture.md`, `docs/development.md` (fixture list). No `todo.md` edit by Craftsman; the orchestrator applies "Todo changes" below.

### Phase 4: read-only header and automations probes (S+S, about 1 day)

Needs: Phase 2 clean, T0.1 (a call-site trace may already give the `Routines-Version` literal and the validate method).

- T4.1 S. `Routines-Version` probe. Using the existing validate request (`POST /api/behaviors/operation/validate`, `src/gateway/adapters/behaviors.ts`) with one harmless action, send it once with `3.0.264101` and once per candidate the spec lists (`3.0.1`, `3.0.161529`, `3.0.286155`, `3.0.294761`) and, if the call-site report gives a literal, that one. Record status and body class only. Secondary account if the owner has one. Check `routines list` afterwards for new routines. Acceptance: a table header value to answer class. Decision rule: bump only if `3.0.264101` is refused (symptom per `routine-recordings.md`: HTTP 200 with `Input failed to validate`) or a candidate changes the answer in a way that matters. If all answer alike, keep the value and record that the header was not discriminating. A single constant change in `src/gateway/wire/routineConvert.ts` and its tests is the whole implementation.
- T4.2 S. GraphQL automations probe: `automations(input: { filter: { types: [ROUTINE] } })` read only, compare the count with the 12 REST routines and list the item shapes. No code change. Acceptance: a written verdict "covers classic routines" or "does not", and D8 stays "keep REST" unless the answer is clearly better and complete.

### Phase 5: reversible write, setEndpointEnablement (M+M+S, about 3 days, owner opt-in)

Needs: Phase 2 and 3 done, T0.1 provenance not negative, an owner answer to the question on enablement, and a confirmed input shape: from introspection (T2.5) or from two agreeing sources (the spec plus `alexapy/const.py` as read second hand; note that they are one lineage, so a dry run and a validation error from Amazon on a throwaway is the real check).

- T5.1 M. Wire and adapter: `SET_ENDPOINT_ENABLEMENT_MUTATION`, `parseEnablement` that requires the echoed endpoint and the new `enablement` and treats a non-empty `error` as not applied, gateway operation `setEndpointEnablement(id, enabled)` classified `OpKind.Write`, `snapshot: true`, `experimental: true`, with a new `VerifyKind` and verifier that re-reads through `probeEndpoints` (add the `VERIFIERS` entry, the registry typecheck enforces it). `plan()` prints the request. Acceptance: tests for a dry run (nothing sent), `errors` on HTTP 200 (failure), echoed id mismatch (failure), verify mismatch (reported not applied); no retry.
- T5.2 M. CLI `devices disable <device>` and `devices enable <device>`, resolved through the inventory like `devices delete` (exact single match, endpoint ids only, applianceIds refused), `--yes` required, `--dry-run` wins, snapshot written. No `--confirm` (reversible), but the help text says what disabling may break (routines that use it). Acceptance: CLI tests, e2e on the mock, `docs/usage.md` and the operations table in `docs/safety.md` updated.
- T5.3 S. Live on one throwaway endpoint: disable, verify immediately and after the delay, enable, verify. Two writes. Record the answers as fixtures. Acceptance: both verifications pass and the endpoint is back in its original state; the experimental label stays until a second clean run.

### Phase 6: removal route comparison (M+S, about 2 days, owner agreement per entry)

Needs: Phase 5 passed (confidence that writes through the new path behave), T0.1, an owner-named entry. Todo already proposes the offline "Alexa App for PC" (REAVER) entry as the first live delete.

- T6.1 M. Add `deregisterEndpoint(endpointId)` as an experimental, destructive, snapshotted, verified operation (`VerifyKind.DeviceAbsent`) in the wire and adapter, not wired to `devices delete`, plus the optional `allowDmsBackedEndpoint` input on `forgetEndpoint` as a documented unused parameter (no CLI flag). Acceptance: dry run output, tests as for `forgetEndpoint`.
- T6.2 S. Live order for the one named stale Echo entry: first the route `devices delete` already uses (REST `DELETE /api/devices/device/<serial>?deviceType=<type>`), snapshot, `--yes --confirm`. Verify immediately, after the delay and after 24 hours. Only if it fails or does nothing, use `deregisterEndpoint` on a second owner-named stale entry. Never both routes on the same entry. Acceptance: a written outcome per route (applied, no-op, refused), whether Amazon restored it, and a decision whether `devices delete` for Echo entries keeps the REST route, adds `deregisterEndpoint` or swaps.
- Echo Buds registrations (12) and the two `amzn1.dgroup` entries remain owner choices. Enablement (T5) is the reversible way to try one first.

### Phase 7: shadow inventory and transport gate (M, then conditional L)

- T7.1 M, optional. Shadow comparison in `doctor --online`: run the app's `CustomerSmartHome` document through the read adapter next to `getSmarthomeDevicesV2`, compare id sets and the fields `alexactl` uses, no behaviour change, no new output unless they differ. Acceptance: on the owner's account the id sets are equal and the differing fields are listed; verdict "migrate", "keep" or "add household devices only".
- T7.2 L, conditional, not scheduled. `FetchTransport` implementing `Transport` from `remote.cookieData`, with its own user agent, timeouts and 429 handling, selected by one factory line in `RemoteLibAdapter.connect`. Starts only on a trigger from "In-house GraphQL client", with an ADR, and its own live read-only protocol. Acceptance defined then.

### Phase 8: close out (S)

- T8.1 S. Final docs and a release note for `groups check --probe` and `devices show --state` (and `devices disable|enable` if Phase 5 ran). Version bump per `docs/releasing.md`, a minor bump because the command surface grows. The orchestrator applies "Todo changes". Deferred control work (D5) gets a one paragraph entry, not a plan.

### Deferred, not scheduled: device control

If the owner asks for control commands, a separate plan covers `setEndpointFeatures`: entry criteria are Phases 2 and 3 done, a live-confirmed payload per feature on a throwaway plug, a refusal for lock, garage door, security panel and camera categories without `--allow-sensitive` (the same idea as the routine keyword scan, but by `displayCategories` from the inventory, which closes the gap noted in `routine-recordings.md`), and in-band error handling (`errors { endpointId code }` per item as well as top level `errors`) (replaced: plan alexa-client-implementation D11 and Phase 10 design the client now and prove it live on test devices, CLI later).

## Dependency graph

```
T0.1 provenance + callsites ----+---------------------------+----------------------+
T0.2 owner answers -------------+------+                    |                      |
T0.3 baseline ------------------+      |                    |                      |
                                       v                    v                      v
T1.1 wire -> T1.2 adapter+ports -> T1.4 e2e mock       (gates Phase 5 on)    (feeds T4.1)
T1.1 -> T1.3 reachability
T1.2 -> T2.1 live probe -> T2.2 by-id -> T2.3 state -> T2.4 fixtures -> T2.6 results log
T2.1 -> T2.5 introspection (optional, owner)
T2.2, T2.4 -> T3.1 groups check --probe -> T3.4 docs
T2.3, T2.4, T1.3 -> T3.2 devices show --state -> T3.3 doctor probe -> T3.4
T2.6 -> T4.1 Routines-Version probe, T4.2 automations probe (parallel)
T3.x, T2.5 or two sources, T0.1 ok -> T5.1 -> T5.2 -> T5.3 -> T6.1 -> T6.2
T3.x -> T7.1 shadow inventory (optional) -> T7.2 (only on a trigger)
all -> T8.1
```

Parallelism: Phase 1 tasks split between two Craftsmen only if one owns `types.ts` and the other the wire files; do not run two on `program.ts` or `groups.ts` at once. Phases 3 and 4 can overlap after Phase 2.

## Effort

| Phase | Tasks | Effort |
|---|---|---|
| 0 | T0.1 to T0.3 | about 0.5 day, mostly waiting |
| 1 | T1.1 to T1.4 | about 3 days |
| 2 | T2.1 to T2.6 | about 2 days plus owner time on vermelho |
| 3 | T3.1 to T3.4 | about 3 days |
| 4 | T4.1, T4.2 | about 1 day |
| 5 | T5.1 to T5.3 | about 3 days, owner opt-in |
| 6 | T6.1, T6.2 | about 2 days, owner agreement |
| 7 | T7.1 (T7.2 conditional) | 1 to 2 days (3 conditional) |
| 8 | T8.1 | 0.5 day |

The useful stopping points are after Phase 3 (two read features, release) and after Phase 4 (header answered).

## Risks

| Risk | Likelihood | Effect | Mitigation |
|---|---|---|---|
| Account action by Amazon (rate limit, session revoke, security email, account lock) | low, unquantified | the stored session or the account stops working | Every new document starts with a single read, 600 ms spacing, stop rules above, no loops, no variants after a refusal, the dedicated account advice in `safety.md`, writes capped per run. A revoked session costs one login and one more registered device. |
| Terms of Service: Amazon's Conditions of Use prohibit reverse engineering of Amazon software and data mining or robots. The spec came from static analysis of an app binary, which is closer to reverse engineering than the existing community-sourced reads | real, accepted by the owner for the existing tool, grows with this work | breach of terms, account action | This is not legal advice and is unverified by a lawyer. EU Directive 2009/24/EC Article 6 allows a lawful user to decompile a program where indispensable to obtain the information needed for interoperability of an independently created program, with limits: the information may not be used for other purposes, may not be given to others except where necessary for interoperability, and may not be used to build a substantially similar program. Article 8 makes contract terms that contradict Article 6 void. Ireland implements it (the Copyright and Related Rights Act 2000 decompilation section, to be confirmed by someone qualified). Personal use of the owner's own account, an independently written client and no copied Amazon code fit that frame. Two conditions the plan keeps: lawful acquisition is a question, since the copy came from APKPure (T0.1 reports on it), and the spec must stay the minimum needed. Keep the repository private, do not commit APK-derived raw artefacts (`gqldocs.json`, `rest_all.txt`, string dumps stay in the gitignored scratch), and review Appendices A and B of the spec before the repository visibility decision in `todo.md` is taken. Amazon's own Agent Terms position in `safety.md` stays as written: compliance is the owner's responsibility. |
| User agent identity tied to 403s (issues 3705 and 3710: GraphQL answers 403 HTML when the app identity flags are off) | medium for any new GraphQL operation | an operation refused for reasons unrelated to the document | Document and identity stay as they are (D6). A 403 is classified `AmbiguousForbiddenError`, never "session expired". On a 403 stop, record the document and the answer class, and ask the owner. No rotation through user agents: it would look like evasion and conflicts with the self identification rule. If a trigger in Phase 7 is met, that is a decision for the owner, not an experiment (superseded by plan alexa-client-implementation D6: a bounded, logged ladder, reads only, gate OG-LADDER). |
| Breaking changes: the server schema moves, enum values change, documents are persisted-only | medium over months | a read turns into `ResponseShapeError` | Tolerant zod schemas, strings not enums, `doctor --online` probes (T3.3), fixtures dated, the experimental label, fail closed (`unknown`, not `absent`). |
| A wrong "absent" leads to removing a live group member | low with T1.1 rules | damage to a group | The probe never writes. `groups set-members` keeps its own checks and snapshot. `unknown` is the default. |
| A disabled endpoint breaks a routine or a group | medium | functional breakage | Reversible by the inverse call, snapshot, throwaway first, help text names the effect. |
| Echo deregistration removes more than intended | medium | a first party device lost | Owner-named stale entry only, REST route first, snapshot, type code check already in the gateway. |
| Static spec is wrong in a detail (variable type `EndpointId` versus `String`, input names) | high for a first try | a GraphQL validation error | A validation error is a read-side failure with no effect. Fix the document from the error, once. Introspection (T2.5) removes most guessing if allowed. |
| Fixtures leak identifiers | low | privacy | Redaction rule and grep in the protocol, `UNVERIFIED` marks kept until recorded. |
| Provenance negative (the APK is not Amazon's) | low, unknown | spec claims misleading | Reads proceed, since Amazon's answer is the check. Phase 5 on is blocked until the owner decides. |

## Todo changes (for the orchestrator to apply after the live checks, nothing edited here)

- "By-id endpoint read for `groups check --probe`" and the `getFireTVEntities` lead: changed to the listEndpoints by id read with `includeHouseholdDevices` (T3.1). `getFireTVEntities` is a library name absent from the app and is dropped as a lead. Closes when T2.2 and T3.1 pass, and the Portal TV id has a classified answer.
- "Per-device detail for smart home devices ... `--state`": implemented by T3.2 through `endpoint(id:)` features. Closes after T2.3 reads the real shapes and T3.2 is released.
- "Unobserved value: `applianceNetworkState.reachability`": changed, not closed. Add the second source (T1.3, T2.3). It closes only when an `UNREACHABLE` or a disagreement is actually observed. Ask the owner whether briefly unplugging a smart plug is acceptable.
- "Verify the `Routines-Version` header": changed to the validate probe (T4.1). The sensitive keyword list and the `ParallelNode` write part stay open.
- "Echo delete live test": changed, adds the comparison with `deregisterEndpoint` (T6.2); same owner agreement needed.
- "Third-party Echo Buds registrations ... cleanup": unchanged owner decision. Adds the option of enabling or disabling first (T5).
- "Record fixtures for the write paths" and "Live test in the safe order": extended with the same protocol, new write fixtures come only from Phases 5 and 6.
- "Groups probe: `memberDevices.items[].associatedUnits` and a group type marker": partly answered by T2.2 (the by-id read can include `associatedUnits`). The spec shows no group type marker, so that half stays open.
- "Watch alexa-remote2 upgrades ... prepare a drop-in GraphQL adapter for device state": the adapter half is closed by Phase 1 to 3. Pinning `alexa-remote2` and `alexa-cookie2` to exact versions stays (`package.json` still has `^8.1.1` and `^5.0.6`).
- New items: provenance and call-site reports consumed (T0.1); legal note review before the repository visibility decision; host question (which of `layla.amazon.co.uk`, `alexa.amazon.co.uk` the live session uses, observation only, no change); control commands deferred (D5).

## Final acceptance criteria

- [ ] `typecheck`, `lint`, `format:check`, `test`, `build`, `test:e2e` pass on the branch tip after every phase.
- [ ] The two new read operations exist in `OPERATIONS` as `OpKind.Read`, a fake gateway and an adapter test cover them, and no new write operation is reachable without `--yes`, a snapshot and the experimental label.
- [ ] Every request the new code builds is a plain `{query, variables}` POST to `/nexus/v1/graphql`: no array body, no persisted hash, one request per call, no replay of non-GET calls (asserted in adapter tests).
- [ ] `groups check --probe` returns present, absent or unknown for every dangling member on the owner's account, never modifies anything, and `unknown` is the result of any error.
- [ ] `devices show --state` prints state and both reachability sources from a recorded real shape, and says so when the feature or the device kind is unsupported.
- [ ] `docs/research/app-spec-live-verification.md` has a row for every claim touched, labelled `VERIFIED-live`, `REFUTED`, `UNKNOWN` or `NOT RUN`, with date and build.
- [ ] Recorded fixtures contain no real identifier (grep clean) and each `UNVERIFIED` mark that remains is a fixture that was not recorded.
- [ ] No identity change: the registration constants, the library user agent and `Agent/alexactl` are unchanged, and a 403 never triggers a user agent variant (superseded by plan alexa-client-implementation D6: a bounded, logged ladder, reads only, gate OG-LADDER).
- [ ] The repository contains no APK-derived raw artefact and the spec text still matches the minimum needed.

## Open questions for the owner

1. Is there a secondary Amazon household account for the writes (Phases 4 to 6)? Recommendation: yes, `safety.md` already advises it; without one, restrict writes to a rediscoverable throwaway such as a Home Assistant virtual switch on the real account and skip T4.1's writes on real data.
2. May the live probe send one or two read-only introspection queries (T2.5)? Recommendation: yes, one refusal ends it. It removes guessing about enum values and the enablement input.
3. Do you want a reversible `devices disable` and `devices enable` (Phase 5)? Recommendation: yes for the stale Echo Buds and soundbar copies, only after Phase 3; it is the lowest-risk way to test an effect before any delete.
4. Which single stale Echo entry may be removed first, and by which route (Phase 6)? Recommendation: the offline "Alexa App for PC" entry by the existing REST route first, as `todo.md` proposes.
5. Is a short, planned unplugging of one smart plug acceptable, to observe an `UNREACHABLE` and finally verify the offline mapping? Recommendation: yes, one plug, a few minutes, read-only checks before and after.
6. Do you accept that a 403 on a new GraphQL document ends the attempt for that document (no user agent changes, no variants)? Recommendation: yes (superseded by plan alexa-client-implementation D6: a bounded, logged ladder, reads only, gate OG-LADDER).
7. Do you want control commands later (turn on and off, brightness)? Recommendation: not now. Say so and it gets its own plan with the sensitive category refusal.
8. Legal comfort: this plan rests on a personal, interoperability reading of EU Directive 2009/24/EC Article 6 for an unverified APKPure copy and a spec that goes beyond a minimum. Do you want a qualified opinion before the repository is made public? Recommendation: keep it private until then, and trim the spec's appendices before any publication.
