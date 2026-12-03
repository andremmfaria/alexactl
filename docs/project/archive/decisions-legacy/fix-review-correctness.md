# Correctness review of the nine proposed alexactl fixes

Lens: are the endpoints, payloads and GraphQL shapes right, and is the evidence enough to act on. Safety and maintainability are covered by the other two reviewers and are not argued here.

Inputs treated as untrusted data: `docs/research/alexa-api-fixes.md`, the cited repos, and the current `src/`. No Amazon call was made. I verified claims by reading the installed `node_modules/alexa-remote2` 8.1.1 source and by fetching the cited files read-only (alexapy `const.py` and `alexaapi.py`, cli-anything-alexa `groups.py`, alexa-mcp `routines.ts` top section and `ARCHITECTURE.md` head, alexa-remote issue 319). Fetches of `ARCHITECTURE.md` and `routines.ts` were truncated by the tool, so the routine body details below the header comment are not independently read by me.

## Verdict table

| # | Fix | Verdict | Confidence |
|---|---|---|---|
| 1 | Device delete via GraphQL `forgetEndpoint` plus read-back | Adopt with changes | High on shape, medium on persistence |
| 2 | Inventory via `getSmarthomeDevicesV2`, reachability fragment | Adopt (V2 part), needs live test (reachability part) | High for V2, low for fragment |
| 3 | Groups via GraphQL create, update, delete | Adopt with changes, needs live test | Medium-high |
| 4 | `apiUserAgentPostfix = Agent/alexactl` | Needs live test | Medium on mechanism, low on benefit |
| 5 | Remove 403 from `isAuthError` | Adopt with changes (the stated fix is mostly a no-op) | High |
| 6 | Routines rewrite to non-v2 write shape | Needs live test | Medium-low |
| 7 | Stale and duplicate detection | Adopt with changes, needs live test for reachability | Medium |
| 8 | Login: refresh path, CSP strip, error text | Adopt docs and error text only, reject CSP patch | Medium |
| 9 | Plan GraphQL migration for state and control | Reject for now (defer) | High |

## Findings that change the researcher's picture

First, the 403 premise in fix 5 does not match the library. In `httpsGetCall` (alexa-remote.js, around lines 1228-1283) only status 401 and 503 are special-cased. A 403 with an HTML body fails `JSON.parse`, is not in the 5xx range, and ends as `callback(new Error('no JSON'), body)`. The error message never contains "403". So `isAuthError` matching `/403/` never fires for a phoenix 403 reached through `httpsGet`; the user sees "no JSON", and alexactl's `call` and `raw` drop the second callback argument (the HTML body) entirely. The research claim that a phoenix 403 will be shown as "session expired" is therefore unproven and probably wrong for these paths. Deleting `403` from the regex is harmless but does not deliver the benefit claimed.

Second, `getSmarthomeDevices` in 8.1.1 does wrap V2 into the legacy nested object (`locationDetails.Default_Location.amazonBridgeDetails...`), exactly as claimed. `Array.isArray(smarthome)` in `inventory.js:25` is false, so the smart home list is always empty. This is confirmed locally.

Third, the same V2 query (alexa-remote.js lines 21-103) has no `applianceGroupNames`, no reachability, and `features` carries only `name` and `operations`. So three more fields that `inventory.js` reads (`applianceGroupNames` for room, `reachability`, `friendlyDescription` is present under `legacyAppliance`) need re-mapping; room has no obvious source in this query.

Fourth, the library auto-retries once on HTTP 503 and on throttle strings, including for POST. For routine create that is a small duplicate-write risk the researcher did not mention (alexa-mcp deliberately never retries create).

## Per fix

### 1. forgetEndpoint (adopt with changes)

Verified directly in alexapy: `GQL_FORGET_ENDPOINT` is `mutation ForgetEndpoint($input: ForgetEndpointInput!) { forgetEndpoint(forgetEndpointInput: $input) { endpointId } }`, variables `{"input": {"endpointId": "<id>"}}`, posted to `/nexus/v1/graphql`, and `_endpoint_mutation` treats a 200 with an `errors` list as failure. The researcher's text matches. The docstring also states it does not set `allowDmsBackedEndpoint`, so Echo and Amazon-registered endpoints are out of scope.

Changes needed. The current command takes one `deviceId` and passes it as both `id` and `applianceId`. The new mutation needs the endpoint `id` (`amzn1.alexa.endpoint.*`), which differs from applianceId, so the command must resolve user input against the V2 list and refuse ambiguous or unmatched ids. `client.raw` goes through `httpsGet` and returns parsed JSON; it does not inspect `errors`, so the command must check `body.errors` and `body.data.forgetEndpoint.endpointId` itself. Must exclude endpoints whose `legacyIdentifiers.dmsIdentifier` is present (Echo class) since the mutation is not meant for them.

Missing evidence: persistence. The "restored shortly afterward" claim is one forum post plus a README, and the "forgetEndpoint persists" claim is the sfnis README. I found no source-level proof either way. Also unverified: that `/nexus/v1/graphql` on `alexa.amazon.co.uk` (alexactl default region) accepts mutations; reads are known to work there via alexa-remote2.

No-Amazon verification: unit test with a fake remote asserting the exact query string, variables, error handling and the id resolution. Minimal live test (secondary account): link a throwaway skill device, run the V2 list, forget exactly one endpoint, re-list immediately, again after 5 and 30 minutes, and confirm absence of both `id` and `applianceId`.

### 2. Inventory via V2 (adopt; reachability needs live test)

The V2 swap is confirmed necessary and sufficient to repair the empty list; call `getSmarthomeDevicesV2` and map `id`, `legacyAppliance.friendlyName`, `legacyAppliance.applianceTypes` or `displayCategories.primary.value`, `legacyAppliance.manufacturerName`, `enablement`. Note V2 failure mode is "Invalid response from server" if `data.endpoints.items` is missing; surface that. Pagination: the library query passes no `endpointsQueryParams`, so truncation on large accounts is possible and unproven; cli-anything uses `disablePagination:true`. The `Reachability` fragment is from one forum script and the union type name is unverified; I could not confirm it from any repo. Do not ship it as the online flag until tested. Until then, set `online` from `enablement === 'ENABLED'` and label it so, because currently every device reads "online" regardless.

No-Amazon verification: fixture test with a captured-shape V2 item. Live test (read-only, any account): run the new query with and without `disablePagination:true`, compare counts, and send the Reachability fragment once, expecting either data or a GraphQL validation error (an error is a safe, informative outcome).

### 3. Groups via GraphQL (adopt with changes, needs live test)

Verified against `groups.py`: the three mutation documents, `{"in": {"friendlyName", "memberDeviceIds"}}`, `{"in": {"deviceGroupId", "memberDeviceIds", "memberDeviceIdsUpdateOperation"}}`, `{"in": {"deviceGroupId"}}`, the real-array requirement, and the one-id-per-call rule for ADD and REMOVE (the file's comment cites a live finding dated 2026-10-07). Errors are returned with HTTP 200 plus `errors`. All match the researcher.

Not verified by me: gotcha 5 (Echo members appearing as JSON strings with `dsn`) comes from a PR description the researcher admits it did not read, and `groups.py` has no such handling. Also the researcher's list query returns only `memberDevices.items[].id`, so a REPLACE built from that list cannot round trip Echo members; this is a real data-loss risk and the evidence is thin. Safer: prefer ADD and REMOVE (one id per call) over REPLACE, and refuse REPLACE if any current member id is not `amzn1.alexa.endpoint.*`.

Also the phoenix 401 versus "works" contradiction is unresolved; adopting GraphQL sidesteps it, but `listGroups` and `inventory` also call `getSmarthomeGroups` (phoenix GET) and must move to `listDeviceGroups` or they may silently break.

The input mapping (user supplies applianceIds today, mutation needs endpoint ids) needs the endpoints query. Live test on a secondary account: create a group with two throwaway endpoints, re-read, ADD one, re-read, REMOVE one, re-read, delete, re-read. Record raw responses at each step.

### 4. apiUserAgentPostfix (needs live test)

Mechanism confirmed: `_options.apiUserAgentPostfix` is read at alexa-remote.js lines 186-187 and appended to the User-Agent at 1165 and 1301. It replaces the default `AlexaRemote/<version>` suffix. Unverified: that the Agent Terms apply to this traffic (the researcher says unresolved and read only a search excerpt) and that a changed UA does not itself trigger rejection; issue 319 shows UA is a live sensitivity in Amazon's current behaviour, and eight UA strings were tested there. A new suffix is a new unknown. Also the terms text requires the token `Agent/[agent name]`; confirm exact required format from the page itself, not an excerpt. Verdict is not a rejection because the code change is one line, but it must be tested before shipping. Minimal live test: with the secondary account, run read-only `getDevices` and the V2 list with the postfix and compare to without; both must succeed.

### 5. isAuthError (adopt with changes)

See finding one. Do both: drop `403` from the regex (a 403 is not evidence the session expired), and make `call` and `raw` pass through the second callback argument so a `no JSON` error can report that an HTML body came back. Without status codes from the library, distinguishing 403 reliably is not possible; best effort is checking whether the body starts with `<`. Existing test `client.test.js` asserts `isAuthError(new Error('403 Forbidden'))` is true and must be updated. Note the regex also matches the bare words `auth`, `login` and `cookie` anywhere in a message, so unrelated errors could be misreported; tighten to `401` and the library's known messages. Evidence is local source, so no live test needed beyond a mock of the HTML-body path.

### 6. Routines rewrite (needs live test)

What I confirmed in `routines.ts`: the header comment states non-v2 endpoints for create (POST), update (PUT with id) and delete (DELETE), the double-encoded trigger payload, the validate-normalised `operationPayload`, "verified end-to-end (2026-07-14)", the `Routines-Version: 3.0.264101` header, and that create must never be retried. The flat body with `triggerJson`, `triggerJsonList`, `sequenceJson` and the "HTTP 200 with Input failed to validate" failure mode I could not read (truncation), so they rest on the researcher's account of one repo. Delete is plausible but the only live claim is the same author's, and sfnis says GraphQL routine delete is forbidden.

Correctness gaps: the converter from the read-shape (what `export` writes today) to the write-shape is not specified and is the hardest part; each action needs a validate round trip, and validate request body format `{type, operationPayload: JSON.stringify(payload)}` is secondhand. `importRoutine` currently posts the file verbatim, so an exported file would never round trip even after the path fix. Treat 200 without `automationId` as failure and do not auto-retry creates (and note the library's own 503 retry).

Recommendation: split. Safe, low-risk first step is only fixing the paths and adding the header for enable and disable via GET then PUT with `status` flipped, tested live; leave full import as experimental until a converter exists and is tested. No-Amazon check: build the body from a fixture and compare against the documented shape; snapshot test only. Minimal live test: on a secondary account create one single-action utterance routine, read back by GET, flip status, delete, confirm 404 or absence from list; stop at the first unexpected response.

### 7. Stale and duplicate detection (adopt with changes)

Read-only, so wrong guesses cost little. Confirmed fields: `enablement`, `legacyAppliance.manufacturerName`, `connectedVia`, `applianceId` prefix, and name grouping from cli-anything. Weak: `SKILL_` and `AAA_` prefix meanings are an author observation, not enforced anywhere; `UNREACHABLE` depends on the unverified fragment; `applianceNetworkState` and `mergedApplianceIds` are unvalidated for this use. Name-only duplicate matching will false-positive on legitimately same-named devices in different rooms. Ship as report-only with the reasons listed per flagged device, and never feed it straight into delete. Live test: run it against a real account and have a human check the first ten flags.

### 8. Login (adopt docs and error text; reject CSP patch)

Refresh path: I confirmed `client.js` passes `formerRegistrationData: session` and persists the `cookie` event data, so the "already implemented" claim holds; I did not verify the refresh actually works end to end. The CSP strip hook is not available through alexactl's options (`authProxy.js` builds a plain option object for `generateAlexaCookie`), so it would require a fork or a patch to node_modules; evidence is a single open issue, unreproduced on co.uk. Reject. Adding error text for known failures is cheap but must say "may be" since impact on amazon.co.uk is unknown. Live test: run `alexactl login` on the secondary account from the actual browser.

### 9. GraphQL state migration (reject for now)

Issue 319 text confirmed: 403 on `/api/phoenix/state` from 2026-11-27, and that `getEndpointFeatures` worked. But the query text was not obtained and alexactl never calls state, so there is nothing to fix. A fix without a spec is speculation. Revisit when a state or control command is requested and the AlexaPy text can be read from source. One related risk worth noting: alexactl still calls other phoenix routes (`getSmarthomeGroups`, `deleteSmarthomeGroup`, the phoenix device delete); these are covered by fixes 1 and 3.

## Cross-cutting evidence gaps

- No live Amazon behaviour was observed by anyone for the amazon.co.uk marketplace; every working claim is from other regions or other authors.
- Persistence of any delete is unproven by source; only read-back after a delay can settle it.
- GraphQL mutations through alexa-remote2's `httpsGet` (rather than alexapy's `_static_request`) are plausible, since the library already POSTs the endpoints query that way, but writes are untried here. Test one cheap mutation first, such as renaming a throwaway device, before the destructive ones.
- Suggested order for live testing on the secondary account: read-only V2 query (fix 2) and groups list, then device rename mutation, then group create, update and delete (3), then forget (1), then routines (6).
