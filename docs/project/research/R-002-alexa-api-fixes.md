# Alexa API fixes for alexactl: research findings

Research date: 2026-11-29. No Amazon endpoint was called and nothing was logged in to. All evidence is from public source code and issue threads. Line numbers refer to files as fetched on 2026-11-29 from the default branch, so they will drift; the repo and path are given so each can be re-found.

Labels: **confirmed** means seen in working source code (not only prose); **inferred** means deduced or reported only in prose or by a single forum post.

## Summary

alexactl's five experimental calls are wrong in at least four of five cases. Routines are not written to `/api/behaviors/v2/automations` (that path is read-only; writes go to the non-v2 path with a double-encoded body). Smart home groups are now a GraphQL surface (`createDeviceGroup`, `updateDeviceGroup`, `deleteDeviceGroup`), not `/api/phoenix/group` POST or PUT. Smart home device deletion should use the GraphQL `forgetEndpoint` mutation, because phoenix DELETE can return success without persisting and, if the id is not URL-encoded, silently does nothing. Separately, reading the local code against `alexa-remote2` 8.1.1 exposed three bugs in already-"stable" commands (section 8), one of which makes the smart home inventory always empty.

## 1. Routines: create, edit, delete, export and import

Source: snordquist/alexa-mcp, `ARCHITECTURE.md` ("Routine write API" section) and `src/routines.ts`. Its author states a live create, update, delete round trip on 2026-07-14. I read the code and notes; I did not run them. Status: **confirmed in source** for the shapes below, **single source** for the live claim.

| Op | Method and path | Evidence |
|---|---|---|
| List | `GET /api/behaviors/v2/automations?limit=N` | alexa-remote `alexa-remote.js:3080-3089` |
| Get one | `GET /api/behaviors/automations/{automationId}` | alexa-mcp `ARCHITECTURE.md` table |
| Create | `POST /api/behaviors/automations` (non-v2; POST to v2 returns 404) | `routines.ts:14,238-239`; `ARCHITECTURE.md` |
| Update | `PUT /api/behaviors/automations/{behaviorId}` with `behaviorId` also in body | `routines.ts:15,237-247` |
| Delete | `DELETE /api/behaviors/automations/{behaviorId}` | `routines.ts:16` |
| Normalise an action | `POST /api/behaviors/operation/validate` | `routines.ts:115-116` |
| Run | `POST /api/behaviors/preview` via `executeAutomationRoutine` | `ARCHITECTURE.md`; alexa-remote `:3091-3093` |

Write body is not the read object. It is flat, with JSON-string sub-fields (from the Alexa Android app's `Automation.serialize()`):

```
{
  "name": "...",
  "status": "ENABLED",                       // or DISABLED
  "triggerJson":     "<JSON string of trigger>",
  "triggerJsonList": ["<same JSON string>"],
  "sequenceJson":    "<JSON string of sequence>"
}
```

The trigger is `{"@type":"com.amazon.alexa.behaviors.model.Trigger","id":null,"skillId":null,"type":"CustomUtterance","payload":"<JSON STRING>"}`; its `payload` is itself a string (double-encoded, `routines.ts:148,160,274`). The sequence is `{"@type":"...Sequence","startNode":<node>}` where a single action is the node and two or more become a `SerialNode` with `nodesToExecute` (constants at `routines.ts:19-23`). Each action node is an `OpaquePayloadOperationNode` whose `operationPayload` is an object, not a string, and must be the object returned by the validate call (`routines.ts:115-116`; the validate request body is `{type, operationPayload: JSON.stringify(payload)}`). Create omits `behaviorId`; the server assigns `amzn1.alexa.automation.<uuid>`. Headers: `Content-Type: application/json` plus `Routines-Version: 3.0.264101` (`routines.ts:55`; the same value is used by alexa-remote at `alexa-remote.js:3463`). Failure mode when the body is wrong: HTTP 200 with `{"message":"Input failed to validate."}`, so a 200 is not success; check for the returned `automationId`.

Consequences for alexactl: `routines export` writes the read-shape from the v2 GET, and `routines import` and `routines edit` POST or PUT that same shape to the v2 path. Both will fail. A working import needs a converter from read-shape to write-shape (stringify trigger payloads, build `sequenceJson`, re-validate each action) and the non-v2 paths. `routines edit` should GET the routine first and PUT the full body (there is no status-only endpoint; enable and disable is a full PUT with `status` flipped, `ARCHITECTURE.md`).

Conflicting evidence on delete: sfnis/AlexaRemoveDevices README says routine deletion through GraphQL is rejected with `FORBIDDEN` and "no known API-based workaround". That concerns GraphQL, not the REST DELETE alexa-mcp uses, so the two do not directly contradict. Treat REST routine delete as plausible but verify read-back after it (GET the id and confirm 404, or list and confirm absence).

jonwilliams84/cli-anything-alexa `core/routines.py` only lists and runs routines, so it gives no write evidence.

## 2. Smart home groups: create, set-members, delete, list

Source: jonwilliams84/cli-anything-alexa `cli_anything/alexa/core/groups.py`. Status: **confirmed in source** (GraphQL documents, variable builders, and the author's live-learned gotchas in comments, 2026-10-07 for the multi-id finding). The same file states that the legacy REST `/api/phoenix/group` "is DEAD, it hard-401s with `'at' and 'ubid' values required`" (`groups.py:3-9`). This contradicts the README premise of alexactl and the guesses `POST /api/phoenix/group` and `PUT /api/phoenix/group/<id>`; none of the surveyed sources use those verbs on that path.

Endpoint: `POST /nexus/v1/graphql`, body `{"query": ..., "variables": ...}`. Documents (`groups.py:51-76`):

```graphql
query { listDeviceGroups(listDeviceGroupsInput:{}) { deviceGroups { id friendlyName{ value{ text } } memberDevices{ items{ id friendlyNameObject{ value{ text } } } } childDeviceGroups{ id friendlyName{ value{ text } } } } } }

mutation($in:CreateDeviceGroupInput!){ createDeviceGroup(createDeviceGroupInput:$in){ __typename } }
mutation($in:UpdateDeviceGroupInput!){ updateDeviceGroup(updateDeviceGroupInput:$in){ __typename } }
mutation($in:DeleteDeviceGroupInput!){ deleteDeviceGroup(deleteDeviceGroupInput:$in){ __typename } }
```

Variables (`groups.py:210-265`):

- create: `{"in": {"friendlyName": "<name>", "memberDeviceIds": ["amzn1.alexa.endpoint.<uuid>", ...]}}`. Do not send `associatedUnitIds`; it causes BAD_REQUEST (`groups.py:26-28`).
- set-members: `{"in": {"deviceGroupId": "amzn1.alexa.endpointGroup.<uuid>", "memberDeviceIds": [...], "memberDeviceIdsUpdateOperation": "REPLACE"}}`. Operation is `ADD`, `REMOVE` or `REPLACE`.
- delete: `{"in": {"deviceGroupId": "<id>"}}`.

Gotchas, all from `groups.py`:

1. IDs are endpoint ids (`amzn1.alexa.endpoint.<uuid>`, GraphQL `endpoints.items[].id`), not applianceIds. Member lists from the old phoenix API are applianceIds and must be mapped via the `endpoints` query (`groups.py:162-205`).
2. `memberDeviceIds` must be a real JSON array. A stringified list is coerced to a one-element list and the server silently no-ops (`groups.py:20-25`).
3. ADD and REMOVE must be sent one id per call. A REMOVE with five ids removed only the first yet returned a success type (`groups.py:337-341`). REPLACE is one call.
4. Always re-read the group afterwards and compare membership (`groups.py:349-407`).
5. Echo devices assigned to a room appear as members, sometimes as a JSON string with `dsn` and `deviceType` rather than an id; omitting them on REPLACE removes the Echo from the room (alandtse/alexa_media_player PR #3744 description). Read the group first and carry those entries through.
6. Amazon returns GraphQL errors with HTTP 200; check `body.errors` (`groups.py:286-288`; alexapy `alexaapi.py:2958-2977`).

The same capability exists in AlexaPy 1.38.0 (keatontaylor/alexapy MR !520) and is exposed in alexa_media_player PR #3744 (open as of 2026-11-29): services `create_smart_home_group`, `set_smart_home_group_members`, `delete_smart_home_group`. That is independent corroboration of existence, but I did not read the PR's diff, so the exact mutation text there is not verified.

Group delete has two candidate routes. REST: `DELETE /api/phoenix/group/{id}` (alexa-remote `alexa-remote.js:3545-3551`, which is what `deleteSmarthomeGroup` currently calls; sfnis README says this route "already persists correctly"). GraphQL: `deleteDeviceGroup` above. They disagree on whether `/api/phoenix/group` is alive (cli-anything-alexa: 401; sfnis: working). The cli-anything claim is date-unknown and the sfnis claim is dated August 2026. Inferred resolution: behaviour may vary by marketplace or by auth state; prefer GraphQL for all group operations and use read-back to verify.

## 3. Smart home devices: GraphQL listing and deletion, and verifying deletion

### Listing

`alexa-remote2` 8.1.1 already lists devices through GraphQL. `getSmarthomeDevicesV2` posts `{query}` to `/nexus/v1/graphql` and returns `res.data.endpoints.items` (`alexa-remote.js:3436-3452`; query text at `:21-103`). **Confirmed.** Fields in that query include `endpointId`, `id`, `friendlyName`, `displayCategories.primary.value`, `legacyIdentifiers.dmsIdentifier`, `legacyAppliance{applianceId applianceTypes endpointTypeId friendlyName friendlyDescription manufacturerName connectedVia modelName entityId capabilities applianceNetworkState isEnabled mergedApplianceIds deduplicatedPairs ...}`, `serialNumber`, `enablement`, `model`, `manufacturer`, `features{name operations{name}}`.

Smaller query used by cli-anything-alexa (`core/endpoints.py:50-55`): `query{ endpoints(endpointsQueryParams:{paginationParams:{disablePagination:true}}){ items{ id legacyAppliance{ applianceId entityId applianceTypes manufacturerName friendlyName } friendlyNameObject{ value{ text } } enablement } } }`. Pagination: without `disablePagination:true` it may truncate; inferred, since alexa-remote's query passes no params and I saw no truncation report.

### Deletion

Two routes exist.

A. Phoenix REST: `DELETE /api/phoenix/appliance/<applianceId>` (`alexa-remote.js:3526-3532`; Shereef/Python-Delete-Alexa-Devices `main.py:276-308` and README, which lists `legacyAppliance.applianceId` as the id). Confirmed to be what several tools use, but two problems are documented:

- `applianceId` for skill devices looks like `SKILL_<base64>_switch#<id>` and contains `#`, `=`, `+` and sometimes `/`. alexa-remote interpolates it raw, so `#` truncates the path as a fragment; the server returns `{"success":true}` and deletes nothing. Fix: `encodeURIComponent` (alexa-mcp `ARCHITECTURE.md` "applianceId URL-encoding"; Shereef `main.py:279` does `quote(appliance_id, safe='')`). An empty body on this DELETE is success, not error.
- Even with correct encoding, a forum report (Home Assistant community, "Remove Devices From Alexa", post #14, 2026-08-12, and the sfnis README) says phoenix DELETE returns success but for skill-linked devices and scenes the entity is restored by Amazon shortly afterward. Status: **inferred** (secondary, community evidence, no source-level reproduction).

B. GraphQL `forgetEndpoint`. **Confirmed in source** in AlexaPy (`alexapy/const.py:219-225`, `alexapy/alexaapi.py:3045-3069`):

```graphql
mutation ForgetEndpoint($input: ForgetEndpointInput!) {
  forgetEndpoint(forgetEndpointInput: $input) { endpointId }
}
```

variables `{"input": {"endpointId": "amzn1.alexa.endpoint.<uuid>"}}`. The AlexaPy docstring notes the request does not set `allowDmsBackedEndpoint`, so it is not meant for Echo devices or other Amazon-registered endpoints. sfnis/AlexaRemoveDevices (README lines 127-133) independently uses the same mutation for devices, scenes and climate sensors, and claims before and after testing that it persists. alexa_media_player PR #3744 exposes it as `forget_smart_home_device`. Check `errors` in the response; AlexaPy treats a response with an `errors` list as failure (`alexaapi.py:2970-2977`). Also available: `setEndpointEnablement` with `enablement` of `ENABLED` or `DISABLED_BY_CUSTOMER` (`alexaapi.py:3032-3042`) and `setEndpointFriendlyName` (cli-anything-alexa `endpoints.py:57-60`).

### Verifying deletion

No source documents an official verification step; the following is **inferred** from the failure modes above and from the group read-back pattern in `groups.py:394-404`: after delete, re-run the endpoints query and require the endpoint `id` and `legacyAppliance.applianceId` to be absent; repeat the check after a delay (the restore reports say "shortly afterward", so a single immediate read is weak evidence); treat HTTP 200, `{"success":true}` and an empty body as non-evidence. For skill-linked devices, sfnis advises fully unlinking the skill account connection, not merely disabling the skill. Native-source devices (Hue, SmartLife) re-sync from their source and reappear unless removed there (cli-anything-alexa `endpoints.py:265-310`).

## 4. Detecting stale or duplicate smart home devices

All fields below are present in the `endpoints` query (`alexa-remote.js:21-103`) unless noted.

- Source or skill: the `applianceId` prefix. `SKILL_...` means a smart-home skill (HA skill, Hue, tado); orphans linger after removal from the skill's exposure filter. `AAA_...` means Matter. (alexa-mcp `ARCHITECTURE.md`, "Where Alexa smart-home devices come from"). Confirmed as observation in the author's notes; not enforced by any code I saw.
- Manufacturer: `legacyAppliance.manufacturerName`. `"Home Assistant"` identifies HA-sourced devices (cli-anything-alexa `appliances.py:46-48`, `endpoints.py:20-22,79`). Native devices show vendor names, for example `"Belkin International Inc."`. **Confirmed.**
- Endpoint id: `id` (`amzn1.alexa.endpoint.<uuid>`), also `endpointId` in the alexa-remote query. The applianceId, endpoint id, display name and phoenix `entityId` are four different identifiers (`endpoints.py:1-22`).
- Matter duplicates: Alexa can create one entry per Echo hub acting as a Matter controller; they differ in `legacyAppliance.connectedVia` (alexa-mcp `ARCHITECTURE.md`). Duplicates can return after re-commissioning.
- Duplicate-name detection: group by normalised display name and flag clusters of two or more, marking native-plus-HA twins (`endpoints.py:218-261`). **Confirmed** as working code, but name-only matching is a heuristic.
- Reachability: **not** a top-level field on the v2 items. A Home Assistant community script (post by TSystem, 2026-05-08, secondary source) queries `features { name properties { ... on Reachability { reachabilityStatusValue } } }` and filters on `"UNREACHABLE"` together with manufacturer. cli-anything-alexa reports that `connections` and `endpointReports` were not consistently available on its live account and falls back to `enablement` (`endpoints.py:29-34`). So: reachability via the `Reachability` feature fragment is **inferred** (works for one author), and `enablement` (`ENABLED`, `DISABLED_BY_CUSTOMER`) is **confirmed** present.
- Other candidates in the query, unverified for staleness use: `applianceNetworkState`, `isEnabled`, `mergedApplianceIds`, `deduplicatedPairs`. **Inferred** relevance; no source uses them for this purpose.
- Ignore Alexa app devices: alexa-remote filters device types `A2IVLV5VM2W81` and `A2TF17PFR55MTB` when building the legacy shape (`alexa-remote.js:3402-3413`).

alexactl's inventory currently reads `d.reachability.reachable`, which exists in neither the GraphQL items nor `getSmarthomeDevices` output after the 8.1.1 migration; it therefore reports every smart home device as online.

## 5. Phoenix 403 status and what replaces state queries

- Apollon77/alexa-remote issue #319 (opened 2026-11-27, still open on 2026-11-29): `POST /api/phoenix/state` returns `403 Forbidden (text/html)` since about 13:42 UTC on 2026-11-27 in the UK, Germany, Italy and the US; eight User-Agent strings tested, fresh auth does not help. The reporter states GraphQL discovery, HTTP/2 push, DND and notifications still work, and that GraphQL `getEndpointFeatures` returned live sensor data from an authenticated session. He notes `querySmarthomeDevices()` and `executeSmarthomeDeviceAction()` in alexa-remote2 8.1.1 still use `/api/phoenix/state` (confirmed in source, `alexa-remote.js:3569-3602` and `:3627-3649`). The reporter's statements are user-reported; I did not independently reproduce.
- alexa_media_player PR #3761 (draft, 2026-11-27): "Restore smart-home light and switch control through GraphQL". It records 403 for both legacy reads and writes in a US report, and uses AlexaPy MR !526. PR #3760 polls temperature and air quality through GraphQL. Issue #3705 on that repo is titled with "[Amazon User-Agent bump] [Amazon /api/phoenix deprecation]".
- I could not retrieve the exact GraphQL query or mutation text for state reads or controls (`getEndpointFeatures` and the PR #3760 or #3761 documents), so state replacement queries are **not specified here**. Cite them from AlexaPy MR !526 when needed.
- Scope for alexactl: alexactl never calls `/api/phoenix/state`. It does call `GET /api/phoenix/group` (via `getSmarthomeGroups`), `DELETE /api/phoenix/appliance/<id>` and `DELETE /api/phoenix/group/<id>`. Whether those return 403 is **not reported** in #319; treat the whole `/api/phoenix` family as deprecating (inferred from the issue titles and the PR language) and prefer GraphQL.
- alexactl's `isAuthError` (`src/client.js:68-71`) matches `/401|403|cookie|login|auth/i`, so a phoenix 403 will be reported to the user as "session expired, run alexactl login", which is misleading and will send them into pointless re-logins.

## 6. DND in alexa-remote2

Yes. **Confirmed** in `alexa-remote.js`:

- Read: `getDoNotDisturb(cb)` calls `getDeviceStatusList`, `GET /api/dnd/device-status-list?_=%t` (`:2218-2223`).
- Write: `setDoNotDisturb(serialOrName, enabled, cb)` does `PUT /api/dnd/status` with body `{deviceSerialNumber, deviceType, enabled}` (`:2513-2526`). It looks the device up in the local `find()` cache, so `getDevices` must have run.
- Also via sequence commands `deviceDoNotDisturb` (boolean, seconds up to 43200, or `"HH:MM"`) and `deviceDoNotDisturbAll` (alexa-remote README changelog, around lines 156-189).
- Per issue #319, DND still worked on 2026-11-27.

## 7. Refresh-token login and alexa-cookie2 bugs

Refresh-token alternative (**confirmed** in docs and source):

- alexa-cookie2 README: the proxy flow registers a device the way the Alexa mobile app does and stores OAuth tokens; `refreshAlexaCookie` takes the same options plus `formerRegistrationData` and returns updated data; always persist the returned object or a new device is registered each run; a cookie lives 14 days, refresh between days 5 and 13 (README lines 17, 43-47).
- The refresh call is `POST api.amazon.com/auth/token` with `source_token_type=refresh_token`, `requested_token_type=access_token` and form-encoded app fields (request log quoted in alexa-cookie issue #190).
- alexa-remote2 does this internally when given `formerRegistrationData`; alexactl already passes `formerRegistrationData: session` and persists the `'cookie'` event data (`src/client.js:84-121`). So a stored refresh token already gives re-login without the proxy, as long as the whole registration object (including `macDms`, `refreshToken`, `localCookie`, `csrf`, `deviceId`) is stored, not only the cookie (alexa-mcp `ARCHITECTURE.md`, "Token persistence"). Note alexa-mcp reports the init callback re-fires on every refresh and that the first callback during a proxy login is a "Please open http://..." error that is a waiting signal, not a failure.
- AlexaPy has `refresh_access_token` (cli-anything-alexa `core/session.py:759-796`), confirming the same OAuth path in the Python stack.

Open or recent alexa-cookie2 bugs relevant to the proxy flow (alexactl pins `^5.0.6`):

| Issue | Date | Problem | Status |
|---|---|---|---|
| #222 | 2026-10-27 | Amazon sends `Content-Security-Policy: upgrade-insecure-requests`; the plain-HTTP proxy forwards it, so the email form POST goes to `https://<proxy>/ax/claim` and fails with `ERR_SSL_PROTOCOL_ERROR` in Chrome. Reporter's workaround strips that directive in `onProxyRes` in `lib/proxy.js` | Open (updated 2026-11-12); reproduced on 5.0.5 and 5.0.6 |
| #224 | 2026-10-29 | amazon.co.jp: after `/ax/claim` and the `/ap/cvf` code step, redirects to `/ap/maplanding` lack `openid.oa2.*`, so success is never detected | Open |
| #190 and PR #191 | 2026-06 | Token refresh failing and proxied page redirecting to `/www.amazon.com/404`; PR #191 merged 2026-07-05 (refresh reuses the existing registration, proxy UA and app version updated, redirect rewriting between amazon hosts). Maintainer asked for token capability registration to be preserved | Closed |
| 5.0.6 changelog | 2026-08-15 | Do not rewrite amazon URLs inside parameters (fixes 404 during 2FA) | Released |

Practical effects: on a plain-HTTP LAN proxy URL, Chrome may fail at the email step (#222); try a browser that does not upgrade or patch the proxy's CSP header. alexactl's default region is amazon.co.uk, whose behaviour was not reported in either open issue, so impact there is **unknown**. alexa-remote README adds: e-mail or SMS 2FA may not work; do not open the proxy URL from a phone that has the Alexa app installed; `proxyOwnIp` must match the host used in the browser or Amazon shows a "deprecated, use the app" QR page. I did not read `src/authProxy.js` beyond confirming it forwards `proxyOwnIp`, `amazonPage`, `amazonPageProxyLanguage` and `userAgent`.

## 8. Required headers, and the August 2026 Agent Terms

### Headers (confirmed, `alexa-remote.js:1295-1311`)

`User-Agent: AppleWebKit PitanguiBridge/2.2.595606.0-[HARDWARE=iPhone14_7][SOFTWARE=17.4.1][DEVICE=iPhone] <apiUserAgentPostfix>` (constant at `:13`; postfix defaults to `AlexaRemote/<version>` at `:186-187`), `Content-Type: application/json; charset=utf-8`, `Accept: application/json; charset=utf-8`, `Accept-Language`, `Referer: https://alexa.<amazonPage>/spa/index.html`, `Origin: https://alexa.<amazonPage>`, `csrf: <value>`, `Cookie`, `Accept-Encoding: gzip, deflate`. The csrf value is parsed from the `csrf=` cookie (`:157-165`). Routines endpoints add `Routines-Version: 3.0.264101`. Shereef's script additionally sends `x-amzn-alexa-app` (captured from the app), a fresh `x-amzn-RequestId` per call, and `Content-Length: 0` on DELETE (`main.py:226-234,243,286-289`). AlexaPy lists several distinct UA strings by request profile (`const.py:49-78`). Late November 2026 issues describe "User-Agent changes" and a "User-Agent bump" that briefly broke and then restored functionality (issue #319 text; alexa_media_player #3705 title); I could not source the specific string, so **the current required UA is unknown**.

### Agent Terms (sourced from Amazon's Conditions of Use, "Last updated: August 14, 2026")

The text below comes from a search-result excerpt of `https://www.amazon.com/gp/help/customer/display.html?nodeId=GLSBYFE9MGKKQXXM` and matches the independently quoted text on toolongdidnotread.it; I did not load the Amazon page itself, so re-read it before relying on exact wording. The section "Agents" applies to software that takes autonomous or semi-autonomous action for a person. It requires: (1) in all HTTP and HTTPS requests the User-Agent must include `Agent/[agent name]` (example `Agent/AmazonAgent`); (2) no concealing that the access is an Agent, including by mimicking human keystroke or navigation speed or patterns, or by completing or circumventing CAPTCHAs; (3) truthful answers when asked whether the caller is a human or computer; (4) no circumventing measures that block, limit or control Agents; plus Amazon may restrict Agent access at its sole discretion and may tell an Agent to stop. A separate Perplexity Comet appeal ruling (Ninth Circuit, 2026-08-04) is reported to leave Amazon's ability to regulate access through terms intact (sneeze.it summary, secondary).

Whether the Alexa web API traffic counts as accessing "Amazon Services" under these terms, and whether alexactl is an "Agent", is a legal interpretation. I could not source an answer; treat it as **unresolved**. Code-level observations that are fact, not interpretation: alexa-remote2 sends an iPhone Alexa-app User-Agent (`:13`), which does not disclose an agent identity; it does accept an `apiUserAgentPostfix` option (`:186-187,1301`), which alexactl does not currently set. alexactl README text "behave like a single human using the Alexa app" and a rate limiter described as such sits awkwardly against clause 2(a) wording, which concerns mimicry designed to conceal automation; rate limiting itself is not prohibited by the quoted text.

## 9. Bugs in current alexactl discovered while checking

All **confirmed** by comparing local files to `alexa-remote.js` 8.1.1 (installed version is 8.1.1, `node_modules/alexa-remote2/package.json`).

1. `src/commands/inventory.js:25`: `getSmarthomeDevices` in 8.1.1 returns an object `{locationDetails:{Default_Location:{amazonBridgeDetails:{amazonBridgeDetails:{LambdaBridge_<id>:{applianceDetails:{applianceDetails:{<id>:device}}}}}}}}` (`alexa-remote.js:3383-3433`), not an array, so `Array.isArray(smarthome)` is false and the smart home list is always empty. Use `getSmarthomeDevicesV2` (flat `items[]`) instead.
2. `src/commands/inventory.js:82`: `deleteSmarthomeDevice({id, applianceId})` passes an object, but the library builds the path as `` `/api/phoenix/appliance/${smarthomeDevice}` `` (`alexa-remote.js:3531`), producing `/api/phoenix/appliance/[object Object]`. Even with a string, the id would need encoding, and phoenix DELETE does not reliably delete. Replace with `forgetEndpoint` over GraphQL plus read-back.
3. `src/commands/inventory.js:30` reachability read does not match any current response shape (section 4).
4. `src/client.js:68-71` treats 403 as an auth error (section 5).
5. `src/client.js:48-65` `raw()` only uses `httpsGet`, which is fine for GraphQL (the library's own `getSmarthomeDevicesV2` does the same with `{method:'POST', data: JSON.stringify({query}), timeout:30000}`), but `raw` drops nothing and adds nothing; a header option for `Routines-Version` is already supported through `flags.headers` (`alexa-remote.js:3462-3464`).
6. `src/commands/groups.js:17,37,...` reads `applianceIds` or `deviceIds` from `getSmarthomeGroups`. The GraphQL group shape uses `memberDevices.items[].id` and `childDeviceGroups[].id` (section 2), and Echo members may be JSON strings.

## Recommended fixes, ranked by confidence

1. **High**: replace `deleteSmarthomeDevice` with the GraphQL `forgetEndpoint` mutation using the endpoint `id`, check `body.errors`, then re-query `endpoints` (immediately and after a delay) to confirm absence. Fall back to phoenix DELETE only with `encodeURIComponent(applianceId)` and a string id, and never trust its 200. Sources: alexapy `const.py:219-225`, `alexaapi.py:3045-3069`; sfnis README; alexa-mcp `ARCHITECTURE.md`; Shereef `main.py:279`.
2. **High**: fix inventory to use `getSmarthomeDevicesV2` and read `legacyAppliance.*`, `id`, `manufacturerName`, `connectedVia`, `enablement`. Add `features{... on Reachability{reachabilityStatusValue}}` to the query for an online flag (reachability fragment is medium confidence; keep `enablement` as the fallback). Source: `alexa-remote.js:3383-3452`.
3. **High**: stop using `/api/phoenix/group` for create and set-members; implement GraphQL `createDeviceGroup`, `updateDeviceGroup` (ADD, REMOVE, REPLACE, one id per call for deltas) and `deleteDeviceGroup`, pass real arrays, map applianceIds to endpoint ids, preserve Echo JSON-string members on REPLACE, and verify by re-reading `listDeviceGroups`. Source: cli-anything-alexa `groups.py`.
4. **High**: set `apiUserAgentPostfix` (for example `Agent/alexactl`) in `createClient`'s `remote.init` options so every API request discloses an agent identity, and review `README.md` wording about behaving like a human against the Agent Terms. Source: `alexa-remote.js:186-187,1301`; Amazon Conditions of Use excerpt. Whether the terms apply is unresolved, but disclosure is low cost.
5. **High**: remove 403 from `isAuthError`, or report 403 distinctly ("endpoint rejected, may be deprecated") so phoenix retirements are not mistaken for expired sessions. Source: issue #319.
6. **Medium-high**: rewrite routines import, edit and delete to the non-v2 paths with the write-shape body (stringified `triggerJson`, `triggerJsonList`, `sequenceJson`, double-encoded trigger payload, `operationPayload` from `/api/behaviors/operation/validate`) plus `Routines-Version: 3.0.264101`; make `export` emit read-shape plus a converter, or export in write-shape; treat HTTP 200 without an `automationId` as failure; verify by `GET /api/behaviors/automations/{id}`. Single-source live verification (alexa-mcp), so test on a secondary account first.
7. **Medium**: add stale and duplicate detection (a read-only `inventory --stale` or `duplicates` command): flag `enablement != ENABLED`, `UNREACHABLE` reachability, `SKILL_` or `AAA_` prefix plus manufacturer not in the user's source-of-truth list, same normalised name across endpoints, and differing `connectedVia` for Matter. Delete only with `--yes`, one at a time, with read-back. Source: `endpoints.py:218-261`, alexa-mcp notes.
8. **Medium**: for login, keep the stored `formerRegistrationData` refresh path (already implemented), document that the whole object must be preserved, and surface known proxy failures (#222 CSP on plain HTTP, #224 on co.jp) in `login` error text; consider stripping `upgrade-insecure-requests` if `src/authProxy.js` allows hooking `onProxyRes`. Impact on amazon.co.uk unverified.
9. **Low**: plan a migration for future state or control features to GraphQL (`getEndpointFeatures` and the controls in AlexaPy MR !526) once the queries can be read from source; alexactl does not use `/api/phoenix/state` today, so nothing is broken by #319 right now.

## Not verified

- Exact GraphQL text for state reads and controls (`getEndpointFeatures`), and whether other `/api/phoenix` GET and DELETE routes are 403 today.
- Whether `/api/phoenix/group` GET and DELETE still work (cli-anything-alexa says dead with 401, sfnis says working).
- Live behaviour of anything above; no Amazon call was made.
- The Amazon Conditions of Use page itself (read via search excerpt only), and any Alexa-specific terms or whether these apply to alexactl.
- The current required User-Agent after the late-November 2026 change.
- Whether REST routine delete still works after 2026-07-14.

## Sources

- https://github.com/Apollon77/alexa-remote (default branch `alexa-remote.js`, `package.json` 8.1.1, README): endpoints, headers, DND, GraphQL query, phoenix methods.
- https://github.com/Apollon77/alexa-remote/issues/319: phoenix 403 report.
- https://github.com/snordquist/alexa-mcp (`ARCHITECTURE.md`, `src/routines.ts`): routine write API, applianceId encoding, device source notes.
- https://github.com/jonwilliams84/cli-anything-alexa (`core/groups.py`, `core/endpoints.py`, `core/appliances.py`, `core/session.py`, `core/smarthome.py`): group GraphQL, endpoint query, duplicate detection, refresh.
- https://gitlab.com/keatontaylor/alexapy (`alexapy/alexaapi.py`, `alexapy/const.py`): `forgetEndpoint`, enablement, `_endpoint_mutation`.
- https://github.com/Shereef/Python-Delete-Alexa-Devices (`main.py`, README): phoenix delete with URL quoting, GraphQL listing, headers.
- https://github.com/sfnis/AlexaRemoveDevices (README) and https://community.home-assistant.io/t/remove-devices-from-alexa/681917/14 : phoenix delete not persisting; `forgetEndpoint`; routine delete rejected over GraphQL.
- https://community.home-assistant.io/t/preventing-alexa-seeing-certain-devices/448736/37 : Reachability feature fragment (secondary, user script).
- https://github.com/alandtse/alexa_media_player/pull/3744, /pull/3761, /issues/3705: group and device services, GraphQL migration, UA bump.
- https://github.com/Apollon77/alexa-cookie (README), issues /190, /222, /224, pull /191: refresh flow and login bugs.
- https://www.amazon.com/gp/help/customer/display.html?nodeId=GLSBYFE9MGKKQXXM (via search excerpt), https://toolongdidnotread.it/companies/amazon/terms/v/20260911_rev01 , https://www.sneeze.it/blog/checkouts-are-for-humans : Agent Terms text and context (secondary).
