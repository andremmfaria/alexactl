# Review of the nine proposed fixes: maintainability lens

Reviewer: thinker (maintainability). Date: 2026-11-29. Scope: coupling to unstable Amazon endpoints, isolation, offline testing, drift detection, upgrade path as alexa-remote2 moves toward TypeScript and GraphQL. Correctness and safety are covered by the other two reviewers and are only mentioned where they change a maintainability call. No Amazon endpoint was called. I read both research files and `src/` (client, guard, groups, inventory, routines) and listed `test/`.

## Verdict in one paragraph

The nine fixes are mostly right on substance but wrong as a unit of work. Eight of them are the same problem seen from different angles: alexactl names Amazon's vocabulary (`call('getSmarthomeGroups')`, `/api/phoenix/group`) all over its commands, so every endpoint change is a change to every command. If each fix is applied in place, the codebase will be patched nine times and still have no way to notice the tenth change. The real deliverable is a seam plus a canary, and the fixes then become small adapter-level changes behind it. Build the seam first, in a form that leaves the tool behaving identically, then land the fixes in the order given at the end.

## Where I challenge the research

1. The research recommends vitest 5. The user constraint is Jest with `__tests__` directories, which is also Jest's default `testMatch`, so no match override is needed (the research's `__tests__` layout is fine; only the runner changes). ESM plus TypeScript under Jest 30 needs a transform (`ts-jest` in ESM mode, or `@swc/jest`) and `node --experimental-vm-modules`. Because ESM module mocking in Jest (`jest.unstable_mockModule`) is awkward, the design should avoid module mocking entirely and inject dependencies by parameter. The repo already does this (`createClient(config, deps)`), so keep that discipline. Existing tests in `test/*.test.js` use `node:test`; they must be ported, not left to rot beside a second runner.
2. The research proposes a router with an ordered adapter list per capability and fallback on `EndpointRetiredError`. For reads that is reasonable. For writes it is a maintenance liability: it keeps the dead legacy path alive as untested, rarely exercised code, and the research itself shows phoenix writes can return success while doing nothing. Fix: no automatic fallback for writes. Each write capability has exactly one adapter. A legacy path, if retained at all, is selected explicitly by config and labelled in `doctor` output.
3. The research lists seven decorators. At roughly 1200 lines, four earn their place: error mapping, rate limit, dry-run guard, verify-after-write. Logging and retry can be added when a command needs them. Retry in particular should wait: the one 403 in evidence is not retryable, and reads in a one-shot CLI are cheap to rerun.
4. The research says routines and groups sources are "confirmed in source". That means the request shape was seen in someone else's code. For maintenance purposes it is equivalent to a fixture of unknown age. Every adapter shape therefore carries a "last verified" note and a doctor check, rather than being treated as settled.
5. Fix 8 suggests stripping `upgrade-insecure-requests` in `authProxy`. Patching a third-party proxy's response path on the strength of one issue that has not been shown to affect amazon.co.uk is a fork in disguise. I narrow it, see the table.

## Target structure

Port and adapters, kept small. Paths are TypeScript, ESM, with `.js` import suffixes as NodeNext requires.

```
src/
  domain/
    types.ts          Device, Group, Routine (alexactl's own shapes)
    errors.ts         AlexaError, AuthExpiredError, EndpointRejectedError,
                      RateLimitedError, ResponseShapeError, VerificationFailedError
    intent.ts         WriteIntent (the "print the exact request" value)
  gateway/
    AlexaGateway.ts   capability interface, no Amazon vocabulary
    factory.ts        createGateway(config, deps): the one composition root
    decorators/       errorMapping.ts, rateLimit.ts, dryRunGuard.ts, verifyAfterWrite.ts
    adapters/
      remoteLib.ts    the only file that imports alexa-remote2 (Echo devices, DND,
                      rename, routine list and run, session refresh)
      graphql.ts      /nexus/v1/graphql: endpoints, forgetEndpoint, groups
      behaviors.ts    /api/behaviors/automations (routine writes)
    transport.ts      Transport port: request({method, path, headers, body}) -> {status, contentType, body}
    wire/             zod schemas per endpoint family, plus mappers wire -> domain
  doctor/
    checks.ts         one check per capability, read-only
    record.ts         redacted capture for fixtures
  commands/           take a gateway, return data
  __tests__/ dirs next to each of the above, plus gateway/__tests__/fixtures/
```

Two points deserve emphasis.

First, a `Transport` port. The GraphQL adapter should not stand up a second HTTP stack with its own cookie and CSRF handling. alexa-remote2's `httpsGet(path, cb, {method, data, headers})` already carries cookie, CSRF, UA and the `apiUserAgentPostfix`, and the library's own `getSmarthomeDevicesV2` uses it for GraphQL. So the first transport implementation wraps `remote.httpsGet`, and lives in `adapters/remoteLib.ts` next to the other library contact. This keeps one auth path. When alexa-remote2 ships its TypeScript or GraphQL migration (open PR 316, so its method signatures may change), the blast radius is the transport implementation and `remoteLib.ts`; adapters above it only see `Transport`. The escape hatch remains: a native-fetch transport can replace it if the library stalls, because session data (cookie, csrf, UA) is already persisted by alexactl.

Second, the wire/domain split. Each adapter parses Amazon's response with a zod schema (`wire/`), then maps to a domain type. Commands never see wire shapes. That is the only reason bug 3 in the research (`d.reachability.reachable` matching nothing) could not have gone unnoticed: a schema would have said the field was absent, and a mapper test would have said the domain `online` was derived from `enablement`.

## Test strategy without live access

Four layers, cheapest first.

1. Pure unit tests: mappers, the stale and duplicate detector, the read-shape to write-shape routine converter, the intent builders, the guard. No I/O. These carry most of the weight and are the right home for fixes 6 and 7.
2. Recorded-fixture contract tests per adapter. A fake `Transport` returns a fixture by (method, path, operation name). The test asserts both that the adapter sends the expected request (path, headers, body, including that `memberDeviceIds` is a real array and that an applianceId is `encodeURIComponent`-encoded) and that the response parses and maps. Request assertions are as valuable as response parsing here, because the research shows the failure modes are silent no-ops caused by malformed requests.
3. Schema drift tests. Fixtures are validated against the same zod schemas production uses. Schemas are tolerant on extras and strict on the few fields alexactl depends on, so an Amazon addition does not fail the build but a removed or retyped field does. Add negative fixtures: HTML 403 body, GraphQL `errors` with HTTP 200, `{"message":"Input failed to validate."}` with HTTP 200, empty-body DELETE success, `{"success":true}` that did nothing. Each must map to a specific typed error or to `VerificationFailedError`.
4. Adapter conformance suite. One parameterised test body run against every adapter that implements a capability (for example `listDevices` against the GraphQL adapter and any future replacement). This is what makes the alexa-remote2 migration safe: a new adapter passes the same suite or it does not ship.

Fixture rules. Store under `gateway/__tests__/fixtures/<family>/<name>.<yyyy-mm-dd>.json`. Capture comes from `alexactl doctor --record <dir>`, which writes raw responses after redaction (cookie, csrf, refresh token, serial numbers, account ids, real device names replaced by stable placeholders, applianceIds keeping their prefix and special characters because `SKILL_`, `AAA_`, `#`, `=`, `+` are the point). Redaction itself gets a test that scans every committed fixture for forbidden patterns. Fixtures for write endpoints cannot be recorded without mutating an account, so they are hand-written from the cited sources and marked `"provenance": "third-party source, unverified live"` in a sidecar field; the contract test treats them as a statement of belief, not evidence. Reads recorded from a real account are marked `"provenance": "recorded"`. This distinction is the main guard against the false confidence that a green suite would otherwise give.

Jest configuration to settle once, in the foundation step: ESM preset, the default `testMatch` (no override), `test("case", ...)` style per the user constraint, and a smoke test that fails if zero tests are discovered.

## Drift detection: `alexactl doctor`

`doctor` is a read-only canary. It issues one request per capability the tool depends on, through the same gateway and rate limiter as real commands, and prints a table of capability, adapter, result. Results are classified, not just pass or fail:

- `ok`: request succeeded and parsed against the schema.
- `drift`: request succeeded, schema failed. Names the field path. This is the "Amazon changed the shape" signal.
- `rejected`: HTTP 403 with `text/html`, or 404 or 410 on a known path. Distinct from auth. This is the "endpoint retired or edge-blocked" signal (issue 319, openHAB 22394).
- `auth`: 401, or an explicit token-refresh failure.
- `rate-limited`: 429 or GraphQL "Too many requests".
- `skipped`: capability has no safe read probe.

Probes: Echo device list, endpoints GraphQL query, `listDeviceGroups`, routines list, DND status, and an optional GraphQL introspection read of the mutation input types (`ForgetEndpointInput`, `CreateDeviceGroupInput`, `UpdateDeviceGroupInput`) to detect mutation drift without calling a mutation. Whether Amazon permits introspection is unverified; the check degrades to `skipped`. Routine write shape has no non-mutating probe except possibly `/api/behaviors/operation/validate`, which I cannot confirm is side-effect free; leave it `skipped` until someone confirms. Doctor also prints alexa-remote2 and alexa-cookie2 installed versions against the tested range, and the effective `apiUserAgentPostfix` and UA string, since the UA has been the cause of breakage twice in the evidence. Exit code is nonzero on `drift`, `rejected`, `auth` so it can run from cron or CI. A scheduled run on a real account, with output uploaded as a diffable artifact, is the practical early warning; it is outside the repo's tests and needs the user's own session.

Dependency pinning supports this: pin `alexa-remote2` and `alexa-cookie2` to exact versions (not `^`) and bump deliberately with a doctor run, because a caret range is how a TypeScript-migration release would arrive unannounced.

## Per-fix review

Numbering follows the research's ranked list.

### 1. Device deletion via GraphQL `forgetEndpoint` with read-back

Verdict: accept, with changes. The substance is right and the current code is demonstrably broken (it passes an object where the library builds a path string). Maintainability changes: no phoenix fallback (see challenge 2), so the phoenix path and its encoding quirks stop being code we own. The mutation text is a constant in `adapters/graphql.ts`, not inline in a command. Verification is the `verifyAfterWrite` decorator calling `listDevices` and asserting the endpoint id and applianceId are gone, with the delayed re-check as an option of the decorator, not logic in the command. Placement: `AlexaGateway.forgetDevice(endpointId)` in `graphql.ts`; decorator in `decorators/verifyAfterWrite.ts`; command only calls the gateway. Tests: request assertion on mutation text and variables; fixtures for success, `errors` array with 200, and a "still present" list response that must raise `VerificationFailedError`. Canary: introspection of `ForgetEndpointInput` if allowed; otherwise none, and the doctor says so rather than implying coverage. Note the AlexaPy caveat that this is not meant for Echo or `allowDmsBackedEndpoint` endpoints; the domain type should carry a source classification so the gateway refuses those at the type level.

### 2. Inventory via `getSmarthomeDevicesV2` and `legacyAppliance.*`

Verdict: accept, and do it first. Read-only, fixes a user-visible bug (always empty list), and produces the fixture and schema that fixes 1, 3 (id mapping) and 7 depend on. Maintainability change: do not call `remote.getSmarthomeDevicesV2` and inherit its large query. Own the query string in `graphql.ts` using the smaller query (id, legacyAppliance subset, friendlyNameObject, enablement) plus optional features. Reason: the library query asks for dozens of fields, and any one of them being removed fails the whole call; a smaller query has a smaller drift surface and the tool decides which fields it depends on. Also decide pagination explicitly (`disablePagination:true`) and test it. Online status: derive from `enablement` first; treat the `Reachability` fragment as a separate optional enrichment so its failure (single-author evidence) degrades to `unknown` rather than breaking inventory. Domain `online` becomes `boolean | "unknown"`, which is honest and avoids repeating bug 3. Placement: `AlexaGateway.listDevices()` in `graphql.ts`, wire schema in `wire/endpoints.ts`, mapper in the same folder. Tests: recorded fixture, with an HA-sourced, a Matter, a native, and an app-device (A2IVLV5VM2W81) entry. Canary: doctor probe of the query.

### 3. Groups via GraphQL create, update, delete

Verdict: accept, but split into two deliverables. (a) Read: `listGroups` via `listDeviceGroups`, which also fixes the stale `applianceIds` mapping in `inventory` and `groups list`; ship with fix 2. (b) Writes: create, set-members, delete, with the applianceId to endpoint id mapping, one-id-per-call ADD and REMOVE, and Echo JSON-string member preservation. These are the most behaviour-dense items in the whole list and all come from one author's live notes, so they deserve the most fixtures and an explicit `experimental` flag in the intent. Placement: `graphql.ts` plus `wire/groups.ts`; the id mapping and Echo-member preservation are pure functions in `domain/` so they can be tested exhaustively offline. `setMembers` should be modelled as computing the desired final set, and the adapter chooses REPLACE; avoid exposing ADD and REMOVE loops to commands, which keeps the "one id per call" quirk inside the adapter where it can be deleted if Amazon fixes it. Tests: request assertions (real arrays, no `associatedUnitIds`), a read-back mismatch fixture raising `VerificationFailedError`. Canary: list probe, and introspection of the three input types.

### 4. `apiUserAgentPostfix` such as `Agent/alexactl`

Verdict: accept as a transport setting; I take no position on the legal question (not my lens). Maintainability angle: UA is the most volatile input in the evidence (openHAB 22394 showed one exact UA string blocked at the edge). So it must be a single config value feeding the transport, never composed in several places, and doctor must print the effective UA and report `rejected` distinctly. The postfix is appended to the library's iPhone-app UA, and Amazon could change what it accepts, so make it overridable by config and an environment variable without a release. One test asserts the init options passed to the library contain the postfix; a second asserts the transport sends it on a GraphQL request. Placement: `config/schema.ts` (zod) and `adapters/remoteLib.ts`.

### 5. Remove 403 from `isAuthError`; distinguish retirement

Verdict: accept; this is the keystone of the drift story and should be second after the foundation. Better than "remove 403": classification by status plus content type plus body. 401 or a library refresh failure: `AuthExpiredError`. 403 with `text/html`: `EndpointRejectedError` (message names the endpoint and says it may be retired or UA-blocked, and says not to re-login). 403 with JSON: unknown, report with the body excerpt, do not guess. 429 or GraphQL "Too many requests": `RateLimitedError`. Never match on free-text substrings such as "cookie", "login", "auth"; the current regex also matches any error message that happens to contain "auth". The classifier is a pure function of a `TransportResult`, so it is trivially testable with the fixtures above. Placement: `decorators/errorMapping.ts` and `domain/errors.ts`; the callback-to-promise conversion stays in `remoteLib.ts`, which must preserve status and content type on the error it throws, otherwise the classifier has nothing to work with. Check what alexa-remote2 actually surfaces in `err` for HTTP failures; I did not verify that it exposes status code, and if it only gives a message string the classifier will need a fallback. That is an open risk for the plan.

### 6. Routines write path (non-v2, write-shape)

Verdict: accept, ranked last among the write paths, behind an `experimental` marker, as the research already advises. Single-source live claim, the largest request body, double JSON encoding, and a failure mode of HTTP 200 with an error message. Maintainability changes: isolate in `adapters/behaviors.ts`, with the read-shape to write-shape converter as a pure function in `domain/routineWire.ts` (stringified `triggerJson`, `triggerJsonList`, `sequenceJson`, trigger payload double-encoded, `SerialNode` construction). Treat per-action `validate` calls as part of the adapter, not the command. Define the export file format explicitly and version it (`{"format":"alexactl-routine/1", ...}`), because today `export` dumps raw library output and `import` posts it back; that coupling to Amazon's read shape is exactly what breaks silently. The export format becomes alexactl's own, the importer converts to Amazon's write shape. Tests: golden-file test of the converter against the documented example, round trip read-shape to write-shape to expected JSON; negative fixture for 200 with "Input failed to validate". Canary: routines list probe only; the write shape is `skipped` unless validate is confirmed safe.

### 7. Stale and duplicate detection

Verdict: accept; best value per unit of maintenance in the list. It is a pure function over the domain `Device[]` produced by fix 2, so it needs no Amazon contact of its own, has no drift surface beyond fix 2's schema, and is fully testable from one fixture. Keep detection rules as small named predicates (`disabled`, `unreachable`, `duplicateName`, `matterDuplicate`, `foreignSource`) returning reasons, so rules can be added or removed without touching the command. Name matching is a heuristic and must be reported as "candidate", never as a verdict; deletion reuses fix 1. Placement: `domain/staleness.ts`; command `inventory --stale`. Tests: table-driven, one case per rule plus a clean inventory yielding zero findings.

### 8. Login: keep refresh path, surface known proxy failures

Verdict: accept narrowly. Keep the existing `formerRegistrationData` handling, move it inside `remoteLib.ts` behind a `SessionStore.save`, and document that the whole registration object is persisted (a test that a saved session round-trips every field). Surfacing known failure text in `login` errors is cheap. Drop the suggestion to strip `upgrade-insecure-requests` in the proxy: it is a patch to a third-party module's internals driven by one open issue with unknown effect on amazon.co.uk. If it proves necessary it belongs in a documented, tested wrapper around the proxy response hook, not in a fork. I did not read `src/authProxy.js` in detail, so I cannot say whether a hook point exists. Canary: doctor's auth probe confirms refresh works, but login itself cannot be probed offline; keep it out of automated checks.

### 9. Plan for GraphQL state and control

Verdict: defer; convert to a design constraint, not a work item. Nothing is broken today and the research could not obtain the query text. The only action now is that `AlexaGateway` reserves a place for `getDeviceState` and `setDeviceState` in its documentation and that no command imports anything from the library. When the first real need appears, the work is one more method in `graphql.ts` with a fixture and a doctor probe. Adding the interface methods without an implementation would be dead code that rots.

## Summary table

| # | Fix | Verdict | Placement |
|---|---|---|---|
| 1 | Device delete via `forgetEndpoint` plus read-back | Accept with changes: no phoenix fallback, verification as a decorator | `gateway/adapters/graphql.ts`, `decorators/verifyAfterWrite.ts`, `AlexaGateway.forgetDevice` |
| 2 | Inventory via GraphQL endpoints | Accept, do first among fixes; own a smaller query, tolerant optional reachability | `adapters/graphql.ts`, `wire/endpoints.ts`, `AlexaGateway.listDevices` |
| 3 | Groups via GraphQL | Accept, split: read ships with fix 2, writes later and experimental | `adapters/graphql.ts`, `wire/groups.ts`, pure id mapping in `domain/` |
| 4 | `apiUserAgentPostfix` | Accept as single config value feeding the transport | `config/schema.ts`, `adapters/remoteLib.ts` transport |
| 5 | Stop treating 403 as auth | Accept, widen to status plus content-type classifier; keystone for drift detection | `decorators/errorMapping.ts`, `domain/errors.ts` |
| 6 | Routines write path | Accept, last of the writes, experimental, own versioned export format | `adapters/behaviors.ts`, pure converter in `domain/routineWire.ts` |
| 7 | Stale and duplicate detection | Accept, highest value per maintenance cost, pure function | `domain/staleness.ts`, command `inventory --stale` |
| 8 | Login and refresh | Accept narrowly; drop proxy CSP patching | `remoteLib.ts` session store; `commands/login.ts` messages |
| 9 | GraphQL state and control plan | Defer; record as design constraint only | Notes in `AlexaGateway.ts`; no code now |

## Sequencing that keeps the tool working

Each step ends with a green suite and a working CLI. No step removes a code path before its replacement has fixtures.

0. Foundation, no behaviour change. Convert to TypeScript ESM. Set up Jest (ESM transform, default `testMatch`, zero-tests-fail guard). Port the existing six test files from `node:test`, keeping assertions identical. Introduce `AlexaGateway` and a `remoteLib` adapter that simply reproduces today's `call` behaviour, move `guardWrite` unchanged into `dryRunGuard`, and create `doctor` with a single probe (Echo device list). Pin library versions exactly. If tests pass before and after, the tool is unchanged.
1. Fix 5, plus `doctor` classification. Small, high leverage, and every later step then fails with accurate messages. Verify the open risk that the library exposes HTTP status.
2. Fix 2 and the read half of fix 3, together with the fixtures and schemas. Replaces two silently wrong reads. Add doctor probes for endpoints and groups. Add `doctor --record` here so fixtures come from the real account early.
3. Fix 4. One setting, added after doctor can show the effective UA and detect an edge block, so a bad outcome is visible immediately and reverted by config.
4. Fix 7. Pure, read-only, rides on step 2's fixtures.
5. Fix 1, device delete. First write on the new stack; the verify decorator is built and tested here and then reused.
6. Fix 3, group writes. Reuses the verify decorator and the id mapping.
7. Fix 6, routines. Last, because it is the least verified.
8. Fix 8 can run at any time after step 0 since it is independent; schedule it wherever convenient. Fix 9 has no step.

## Calibration

Confidence is high that the seam plus canary is the right shape; the evidence for endpoint churn is strong and recent (phoenix 403 on 2026-11-27, UA block on 2026-11-19, library TypeScript PR open). Confidence is medium on the specific adapter boundaries, since I have not seen how `alexa-remote2` surfaces HTTP errors or whether `httpsGet` keeps its current signature after its migration. The strongest argument against this design is that it is more structure than a 1200 line tool needs, and that the same fixes applied in place would ship sooner. I accept that cost because the same research shows three of the current "stable" commands are already wrong against the library they use, which is what you get without schemas and a canary. What would change my mind: if Amazon retires the GraphQL surface too, or if the library's TypeScript release stabilises and exposes a typed, versioned API for these capabilities, then the transport port shrinks and the adapter layer should be simplified to use it directly.
