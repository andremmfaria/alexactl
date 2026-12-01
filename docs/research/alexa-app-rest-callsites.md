# Alexa app REST call sites (Hermes bytecode disassembly)

Follow-up to `alexa-app-api-spec.md` section 5 and section 11. That spec could not recover HTTP method, body, headers or response handling because the JS bundle is compiled Hermes bytecode. This document fills part of that gap by disassembling the bundle and reading the call sites. Static analysis only: the app was never run and Amazon was never contacted.

After plan Phase 2 the machine readable source of truth is `lib/alexa-client/spec`; this document is research input.

## 1. Tool and method

- Tool: hermes-dec 0.1.8 (P1sec/hermes-dec, cloned 2026-12-01, HEAD of the default branch), installed with pip into the venv `rev/tools/venv` on devel. The package ships `hbc96.py` opcode tables, and `hbc-file-parser` reports `Version 96` for `assets/index.bundle.hbc`, so it works on this bundle. hbctool and a custom decoder were not needed, and no hermesc/hbcdump build was attempted.
- Input: `rev/out/x/assets/index.bundle.hbc` (123.7 MB, 329171 functions, 0x8d5d6 strings).
- Disassembly: `hbc-disassembler` ran to completion in about 2 minutes on devel and wrote `rev/out/hd/index.hasm` (1.09 GB). The decompiler (`hbc-decompiler`) was not run: it is far slower on 329k functions and the disassembly was enough.
- Helper scripts written for this task (new files, nothing existing was overwritten): `rev/out/hd_verbs.py` (extract endpoint descriptor objects), `rev/out/hd_fn.py` (function index, find, show, raw), `rev/out/hd_sum.py` (one line HTTP-ish summary per function range), `rev/out/hd_defs.py` (find where an identifier is exported). Generated data: `rev/out/hd/fnidx.json` (function id to line range), `rev/out/hd/verbs.json` (615 descriptors), `rev/out/hd/*.txt` scratch finds.
- Evidence labels: CONFIRMED means a literal or call sequence in the disassembly, cited as function id (`#N`) plus identifiers only. INFERRED means a reasoned reading that the disassembly does not state outright. No Amazon code is quoted beyond short identifiers.

## 2. Key discovery: a generated REST client table with verbs

The bundle contains a generated client table in functions `#32520` to about `#32620`. Each entry is a constant object literal with three keys `label`, `uri`, `verb`, for example the BootstrapApp entry (`#32532`) holds label BootstrapApp, uri `/api/bootstrap`, verb GET. Extraction found 615 distinct entries: 337 GET, 189 POST, 61 PUT, 28 DELETE. The uri keeps the `{name}` placeholders and `;` as the query joiner described in the spec. This gives a CONFIRMED declared HTTP method for every path in it, which was the biggest gap in the spec. Barrel modules (`#31585`, `#32053`) re-export these labels by name.

Caveats:

- The table declares the method per label. It does not by itself prove that the app calls every entry at run time (INFERRED that the app does for most, since the same labels appear as call arguments, for example `GetDevicesV2` in `#33104`).
- Request bodies and response models are not in the table. They are in the callers (section 4).
- Some paths in the spec Appendix A are NOT in this table (for example `/api/devices-v2/device`, `/api/behaviors/v2/automations`, `/api/behaviors/executeRoutine`, `/api/routines/*`, `/api/np/list-*`, `/api/smarthome/*`, `/api/v1/csrf`, `/v1/alerts/*`). They live in other modules that call a data service with an explicit `path` (section 4 and 5).

## 3. Method per path (from the descriptor table)

CONFIRMED by descriptor object literal in the function id shown. Paths relevant to alexactl:

| Path | Method | Label | Fn |
|---|---|---|---|
| `/api/bootstrap` | GET | BootstrapApp | #32532 |
| `/api/devices/device` | POST | RegisterDevice | #32549 |
| `/api/devices/app` | POST | RegisterApp | #32549 |
| `/api/devices/device/{serialNumber}?deviceType={deviceType}` | DELETE | DeregisterDevice | #32549 |
| `/api/devices/{deviceTypeGroup}/{serialNumber}?deviceType={deviceType}` | DELETE | DeregisterDevice | #32549 |
| `/api/devices/{deviceTypeGroup}/{serialNumber}` | PUT | UpdateDevice | #32549 |
| `/api/devices/{deviceTypeGroup}?cached={cached}` | GET | GetDevices | #32549 |
| `/api/devices-v2/{deviceTypeGroup}?cached={cached}` | GET | GetDevicesV2 | #32549 |
| `/api/devices-v2/{deviceTypeGroup}/{deviceSerialNumber}` | PUT | UpdateDeviceV2 | #32549 |
| `/api/device-preferences?cached={cached}` | GET | GetDevicePreferencesList | #32550 |
| `/api/device-preferences/{id}` | PUT | SetDevicePreferences | #32550 |
| `/api/device-preferences/set-default` | POST | SetDefaultDevicePreferences | #32550 |
| `/api/device-locale/{deviceSerialNumber}/{deviceType}` | PUT (GET at `/api/device-locale/{deviceId}/{deviceType}`) | SetDeviceLocale / GetDeviceLocale | #32550 |
| `/api/device-time-zone/{deviceId}/{deviceType}` | PUT | SetDeviceTimeZone | #32550 |
| `/api/behaviors/automations?limit={limit};nextToken={nextToken}` | GET | GetBehaviors | #32531 |
| `/api/behaviors/automations` | POST | CreateBehavior | #32531 |
| `/api/behaviors/automations/{automationId}` | GET | GetBehavior | #32531 |
| `/api/behaviors/automations/{behaviorId}` | PUT / DELETE | UpdateBehavior / DeleteBehavior | #32531 |
| `/api/behaviors/preview` | POST | PreviewBehavior | #32531 |
| `/api/behaviors/operation/validate` | POST | BehaviorsValidateOperation | #32531 |
| `/api/behaviors/devices`, `/skills`, `/blacklist`, `/v2/skills`, `?skillId=` triggers/entities/actionDefinitions | GET | GetBehaviorsDevices etc | #32531 |
| `/api/phoenix/` | GET (list), DELETE | ListNetworkDetail / DeleteNetworkDetail | #32536 |
| `/api/phoenix/state` | POST (read) and PUT (write) | GetState / SetState | #32536 |
| `/api/phoenix/appliance/{applianceId}` | DELETE | DeleteAppliance | #32536 |
| `/api/phoenix/appliance/{applianceId}/enablement` | PUT | SetApplianceEnablement | #32536 |
| `/api/phoenix/v2/appliance/{applianceId}/enablement` | PUT | SetApplianceEnablementV2 | #32536 |
| `/api/phoenix/appliance/{targetEntityId}/preference` | PUT | UpdateApplianceCustomerPreference | #32536 |
| `/api/phoenix/appliances/type` | PUT | SetCustomApplianceType | #32536 |
| `/api/phoenix/discovery` | POST | StartApplianceDiscovery | #32536 |
| `/api/phoenix/group/` | GET / POST | ListApplianceGroups / CreateApplianceGroup | #32536 |
| `/api/phoenix/group/{groupId}` | PUT / DELETE | UpdateApplianceGroup / DeleteApplianceGroup | #32536 |
| `/api/phoenix/alias/` and `/{aliasId}` | POST / PUT, DELETE | CreateAlias / UpdateAlias / DeleteAlias | #32536 |
| `/api/phoenix/reset` | POST | PhilipsReset | #32536 |
| `/api/notifications?cached={cached}` | GET | GetNotifications | #32548 |
| `/api/notifications/{notificationId}` | GET / PUT / DELETE | GetNotification / UpdateNotification / DeleteNotification | #32548 |
| `/api/notification/sounds?...` | GET | GetNotificationSounds | #32548 |
| `/api/notification/default-sound` | PUT (GET with query) | SetDefaultNotificationSound | #32548 |
| `/api/np/command?deviceSerialNumber=..;deviceType=..` | POST | NPExecuteCommand | #32620 |
| `/api/np/player?...` | GET | player state | #32620 |
| `/api/np/queue?...` | GET | queue | #32620 |
| `/api/media/state?deviceSerialNumber=..;deviceType=..` | GET | GetDevicePlayerState | #32540 |
| `/api/media/queue?...` | GET | GetNowPlayingQueue | #32540 |
| `/api/media/play-historical-queue` | POST | PlayHistoricalMediaQueue | #32540 |
| `/api/media/thumbs-up`, `/thumbs-down`, `/favorite-content`, `/radio`, `/play-it-again`, `/preference`, `/scan-content` | POST | ThumbsUp etc | #32540 |
| `/api/dnd/status` | PUT; GET with `?deviceType=..;deviceSerialNumber=..` | DoNotDisturbPutStatus / GetStatus | #32553 |
| `/api/dnd/schedule` | PUT; GET with query | DoNotDisturbPutSchedule / GetSchedule | #32553 |
| `/api/dnd/device-status-list` | GET | DoNotDisturbGetDeviceStatusList | #32553 |
| `/api/household` | GET | GetHouseholdCustomerData | #32570 |
| `/api/household/CSRFToken?householdOperationName=..;sessionId=..;directedId=..` | GET | GetCSRFToken | #32570 |
| `/api/household/removeUser` | POST | RemoveUserFromHousehold | #32570 |
| `/api/customer-status` | GET / POST | GetCustomerStatus / UpdateCustomerStatus | #32532 |
| `/api/customer-preferences` | GET / POST | GetCustomerPreferences / UpdateCustomerPreferences | #32532 |
| `/api/set-customer-pfm` | POST | SetCustomerPreferredMarketplace | #32532 |
| `/api/app-version-info` | POST | UpdateAppVersionInfo | #32532 |
| `/api/users/me?version=..;platform=..` and `/features?...` | GET | GetVoxCustomer / GetVoxCustomerFeatures | #32614 |
| `/api/namedLists`, `/{listId}`, `/{listId}/item`, `/{listId}/item/{itemId}`, `/{listIds}/items?...` | GET/POST/PUT/DELETE as listed in the appendix | NamedList ops | #32538 |
| `/api/todos`, `/api/todos/{toDoItemId}` | POST / PUT / GET | CreateToDoEntry / UpdateToDoEntry / FetchToDoById | #32541 |
| `/api/activities`, `/{activityId}`, `/thumbs-down/{activityId}` | GET / DELETE / POST | GetActivities / DeleteActivity / ThumbsUpDownActivity | #32542 |
| `/api/cards`, `/api/cards/{cardId}` | GET, DELETE | GetCards / DeleteCard | #32543 |
| `/api/lemur/tail/` and `/tail/{clusterId}` | POST, PUT, DELETE | CreateCluster / UpdateCluster / DeleteCluster | #32537 |
| `/api/lemur/conspiracy`, `/conspiracy2`, `/viabilityStatus`, `?tupleInLemur=..&clusterType=..` | GET | multi room reads | #32537 |
| `/api/mobilepushnotifications/register`, `/unregister`, `/registerWithDMPS`, `/unregisterWithDMPS`, `/setpermission` | POST (getpermissions is GET) | push registration | #32601 |
| `/api/skills/enabled` | GET | GetEnabledSkills | #32557 |
| `/api/bluetooth?cached=..` and `/pair-sink` etc | GET, POST | bluetooth | #32529 |

The complete 615 row list (verb, uri, label, function id) is in Appendix A below and as JSON in `rev/out/hd/verbs.json`.

## 4. Call sites with request and response detail

### 4.1 HTTP client shape (CONFIRMED)

Two call conventions recur.

- Descriptor plus makeAPICall (`#33095`, `#33104` and neighbours): wrappers pass a descriptor label and a `MetricLabels` constant to `makeAPICall`, for example `GetDevicesV2` with `LIST_AED` (`#33104`), `DeregisterDeviceV1` with `DEREGISTER_DEVICE` (`#33119`), `GetDeviceOpMode` (`#33114`). Response checks use `checkResponse` and `checkMultiStatusResponse`, and a request helper `buildAcceptLanguageHeader` is present (`#33095`).
- Data service with explicit request object: `dataService.get|post|put|delete|getAsObservable` called with an object holding `path`, `headers`, `body`, `operationName` (routines, `#137590`) or `body`, `metricLabel`, `operationName` (smart home ApiClient, `#60728`), plus a `cacheable` flag and `operationName` in a small options literal (`#142797`, `#142800`).

### 4.2 Auth and request identity (CONFIRMED partial)

- Bearer token: the auth helper in `#29738` builds an `Authorization` value from `bearer` plus `getAccessToken`, selected by platform (`Platform.OS`, strings `android`/`ios`/`web`). Smart home calls to `https://api.amazonalexa.com` (directive endpoint, `#60738`, and DAAPI set associated units, `#60702`) carry the `bearer` scheme.
- Cookie session: the same helper gathers `Cookie` from `getCookies` / `getActorCookies` with a `cookieType` of `actor` or `profile` and a `personId` / `directedId` (`#29738`). Another client factory is named `withCookieAuth` (`#49259`). So alexa.amazon.* first party REST (`/api/*`) is cookie authenticated in the app, as the spec already assumed for alexactl, and api.amazonalexa.com calls use a bearer token. Which scheme each individual path uses is not provable per path from this view (INFERRED: `/api/*` cookie, `api.amazonalexa.com` bearer).
- CSRF: the app has a CSRF fetch path `GET /api/v1/csrf` (path getter `#204947`, which prefixes `getBaseUri`) and household specific `GET /api/household/CSRFToken` (`#32570`). The ISP purchase flow reads a response header named `anti-csrftoken-a2z` and aborts if absent (`#231833`). The cookie/header name used for general REST writes was not isolated (UNDECODED, see section 7).
- Routines headers (CONFIRMED, `#137567` and constants module `#137638`): every routines request is built by `routinesHeaders`, which sets `Routines-Version` to the constant `3.0.286155`, and `x-amzn-TimezoneId` to the device `dateTimeSettings.timeZoneId`. Both header names and the version string are literal constants in `#137638`.

### 4.3 Routines and behaviors (CONFIRMED, module `#137638`, callers `#137570` to `#137593`)

| Operation | Method and path (path builder fn) | Request | Response handling |
|---|---|---|---|
| GetRoutinesAndGroups (`#137570`) | GET `/api/routines/routinesandgroups` | headers from routinesHeaders, no body | raw body |
| GetRoutineGroup (`#137572`) | GET `/api/routines/group/{id}` (`#137647`) | headers | raw body |
| CreateRoutineGroup (`#137593`) | POST `/api/routines/group` | headers plus JSON body | reads `groupId` from response body, throws "returned no groupId" if missing |
| UpdateRoutineGroup (`#137587`) | PUT `/api/routines/group/{id}` (`#137646`) | headers plus body | `assertRoutinesResponseOk` |
| GetBehavior (`#137578`) | GET `/api/behaviors/automations/{id}` (`#137644`) | headers | raw body |
| CreateBehavior (`#137590`) | POST `/api/behaviors/automations` | headers plus body | reads `body.automationId`, throws "returned no automationId" if missing; failure message includes stringified body |
| UpdateBehavior (`#137584`) | PUT `/api/behaviors/automations/{id}` (`#137645`) | headers plus body | `assertRoutinesResponseOk` |
| DeleteBehavior (`#137575`) | DELETE `/api/behaviors/automations/{id}` (`#137643`) | headers, no body | status check |
| UpdateRoutineStatus (`#137581`) | PUT `/api/routines/routine/{id}/status` (`#137648`) | headers plus body, literal `ENABLED` used as a status value | status check |

Response field names confirmed here: `automationId` (create behavior), `groupId` (create routine group). Request body field names for the automation payload itself are built by large builder functions (for example `buildThermostatAutomaticControlGroupRequest`, `buildThermostatAutomaticControlRoutineUpdateRequest`, referenced from `#137596` and `#137619`); they were not decoded (UNDECODED). The grouped routine experience constant is `THERMOSTAT_AUTOMATIC_GROUPED_ROUTINE` (`#137638`).

Execute and list (module `#142786`, ApiManager):

- `apiManager.getRoutines` (`#142797`): GET `routinesApiPath`, which getter `#157501` concatenates to `/api/behaviors/v2/automations`; options literal has `cacheable` false and `operationName` `getBehaviorsV2`. The status code is checked and the body is passed to `buildBehaviorsFromResponse`. CONFIRMED method GET, INFERRED response is a list of behaviors (the builder name).
- `apiManager.executeSingleRoutine` (`#142800`): POST `executeRoutineApiPath` = `/api/behaviors/executeRoutine` (getter `#157504`); options literal has `cacheable` false, `body` and `operationName` `ExecuteRoutine`. The body gets fields `automationId`, `deviceType` and `deviceSerialNumber` (the last two from `deviceService.current.amazonInfo`, the current phone as the executing device). There is a batch variant `executeRoutinesBatch` (`#142803`) with a burst rate constant `EXECUTE_ROUTINE_BURST_RATE`. All CONFIRMED.

### 4.4 Devices

- `GET /api/devices-v2/device` (smart home ApiClient, getter `#60668`, caller `#60688`): `dataService.getAsObservable` with label `listAlexaEnabledDevices`; `?cached=false` variant is a separate url (`alexaEnabledDevicesWithoutCacheUrl`, `#60669`); caching constant `CACHE_TTL_DEFAULT`. Response handled by `checkResponse` then `ListAlexaEnabledDevicesResponse.deserialize(body)` (`#60689`, `#60377`). CONFIRMED. The deserialize reads the array at `devices` and builds `alexaEnabledDevices` (`#60377`). The per device model (`#33647`) reads `accountName`, `capabilities`, `deviceAccountId`, `deviceFamily`, `deviceOwnerCustomerId`, `deviceType`, `online`, `serialNumber`, `softwareVersion`, `clusterMembers`, `parentClusters`, `appDeviceList`, `charging`, `deviceTypeFriendlyName`, `essid`, `language`, `macAddress`, `postalCode`, `registrationId`, `remainingBatteryLevel` (CONFIRMED; plain device list fields).
- `GET /api/devices-v2/device?cached=true`: used by the SoftAP setup flow via `DATA_SERVICE.get` (`#216676`), which throws "device was not online" when the new device is absent (CONFIRMED).
- `DELETE /api/devices/device/{serialNumber}?deviceType={deviceType}`: descriptor in `#32549` (method CONFIRMED), caller `#33119` via `makeAPICall` with metric `DEREGISTER_DEVICE`. The request body is empty by construction (DELETE with query), INFERRED. The variant `/api/devices/{deviceTypeGroup}/{serialNumber}?deviceType=..` also exists.
- `POST /api/devices/device` (RegisterDevice): SoftAP step builds a `post` call with an `oauthToken` and a JSON body from `REGISTER_DEVICE` (`#216739`). Body field names not decoded.
- `PUT /api/devices-v2/{deviceTypeGroup}/{deviceSerialNumber}` is `UpdateDeviceV2` (metric `UPDATE_AED`, `#33105`).

### 4.5 Smart home (phoenix and new)

- `POST /api/phoenix/state` (GetState): caller `#60732` on path getter `entityControlPathUrl`: `dataService.post` with `body`, `metricLabel getState`; it accepts an array or object and runs the input through `compress`; the request field is `stateRequests` (CONFIRMED identifiers). Response handling: `StatusCode` OK, BAD_REQUEST, SERVER_ERROR mapped to error codes `DWCS_GET_STATE_500` / `DWCS_GET_STATE_400`, and the body is read as `DeviceStates` (`#60733`).
- `PUT /api/phoenix/state` (SetState): `#60735`, `dataService.put`, same path getter, body array or object, response `SetEntityControlsResponse.deserialize(body)` with error codes `DWCS_SET_STATE_500` / `DWCS_SET_STATE_400` (`#60736`). CONFIRMED.
- `GET /api/phoenix` (network detail list): `#60686`, `getAsObservable`, urls `networkDetailsUrl` and `networkDetailsIncludeRelationshipsUrl` (`?includeRelationships=true`), response `ListNetworkDetailResponse.deserialize` after `assertResponse` and JSON parse (`#60687`). CONFIRMED.
- `/api/phoenix/appliance/{id}` DELETE: caller `#60699` `dataService.delete`, result classes `ApplianceDeletionResult` (Failed, PartiallySuccessful, Successful) (`#60697`). CONFIRMED.
- `/api/phoenix/group`: list is `getAsObservable` returning `ListApplianceGroupsResponse` (`#60726`, `#60727`), create is `post` with `serialize`d body (`#60704`), update is `put` (`#60706`), delete is `delete` (`#60708`). CONFIRMED.
- `/api/phoenix/alias`: POST with `createOrUpdateAliasRequestBody` and entity types ALIAS/APPLIANCE (`#60756`), PUT `{aliasId}` (`#60758`), DELETE (`#60763`). CONFIRMED.
- `POST /api/smarthome/v2/endpoints` (findEndpoints): `#60728`, `dataService.post` with `body`, `operationName findEndpoints`, response `FindEndpointsResult.deserialize` (`#60729`). Path getter `#60685`. CONFIRMED.
- `GET /api/smarthome/v1/presentation/devices/control` (layout templates): `getAsObservable` for specific and batch layout (`#60690`, `#60692`), response `BatchControlLayouts`. CONFIRMED.
- `/nexus/v1/graphql` (getter `#60680`): all GraphQL call sites are `dataService.post` with `query` in `body`, `compress`, and a `metricLabel`; responses read `body.data`. One mutation is assembled by string concatenation (`setEndpointFeatures`, `#60748`) with fields `endpointId`, `featureName`, `featureOperationName` and error enum `FeatureControlErrorCode` (`#60750`). CONFIRMED.

### 4.6 Now playing and media

- `/api/np/list-media-sessions`, `/api/np/media-session`, `/api/np/list-targets`, `/api/np/cast-media-session`, `/api/np/control-media-session` are keys of a url constants object (`#45283`, keys `ListMediaSessionUrl`, `GetMediaSessionUrl`, `ListTargetsUrl`, `CastMediaSessionUrl`, ...). `ListTargets` and `GetMediaSession` are GET through `BaseApiManager.get` after `addParameterToURL` (`#45853`, `#45856`), with a cache `ttl` in minutes and `transformResponse` helpers (`#45850`, `#45859`). CONFIRMED GET for those two and for ListMediaSessions (`#45850`). Control and cast methods (the control saga constants exist, `#45281`) were not traced (INFERRED POST).
- `POST /api/np/command?deviceSerialNumber=..;deviceType=..` is a descriptor entry (`#32620`, CONFIRMED method); body shape not decoded.

### 4.7 Notifications

- `GET /api/notifications` is also used inside settings search (`#224549`): `dataService.get` with a path built from `/api/notifications?` plus `mobileDsn=` and `personId=` query parameters, label `settingsSearchListTasks`. CONFIRMED.
- The main notification list in the current build goes through a GraphQL query `GET_NOTIFICATIONS_QUERY` with fetch policy `network-only` (`#100764`), returning a `notifications` array of items with `notificationId` (`#100765`). INFERRED that REST `/api/notifications` is kept for legacy paths.
- Method for item operations: GET/PUT/DELETE `/api/notifications/{notificationId}` and GET `?cached=` (descriptors `#32548`, CONFIRMED). PUT/POST body field names for creating reminders or alarms were not decoded (UNDECODED); `POST /api/notifications` is not a descriptor entry (the base path string exists, spec Appendix A, but no create verb was found).

### 4.8 Bootstrap

- `GET /api/bootstrap` (`#32532`). Callers use `baseRequest(BootstrapApp)` and read `body.authentication.customerEmail` (`#226808`). CONFIRMED. Other fields of the response were not enumerated (UNDECODED).

## 5. Summary: alexactl paths traced

| alexactl path | Method | Body (request) | Response | Label |
|---|---|---|---|---|
| `/api/devices-v2/device` | GET (`?cached=true` or `?cached=false`) | none | `{devices:[{accountName,capabilities,deviceAccountId,deviceFamily,deviceOwnerCustomerId,deviceType,online,serialNumber,softwareVersion,clusterMembers,parentClusters,...}]}` | CONFIRMED |
| `/api/devices/device/{serial}?deviceType=` | DELETE | none | not decoded | method CONFIRMED, body INFERRED none |
| `/api/devices/device` | POST | `oauthToken` plus device fields (SoftAP register), not decoded | not decoded | method CONFIRMED |
| `/api/behaviors/automations` | GET list (`limit`, `nextToken`), POST create | create: JSON automation object | create: `automationId` | CONFIRMED |
| `/api/behaviors/automations/{id}` | GET, PUT, DELETE | PUT: JSON automation object | assert ok | CONFIRMED |
| `/api/behaviors/v2/automations` | GET | none | list of behaviors via `buildBehaviorsFromResponse` | method CONFIRMED, shape INFERRED |
| `/api/behaviors/executeRoutine` | POST | `{automationId, deviceType, deviceSerialNumber}` | status checked only | CONFIRMED |
| `/api/behaviors/preview` | POST | not traced | not traced | method CONFIRMED (descriptor `#32531`) |
| `/api/behaviors/operation/validate` | POST | not traced | not traced | method CONFIRMED |
| `/api/routines/routinesandgroups` | GET | none | raw | CONFIRMED |
| `/api/routines/group[/{id}]` | POST, GET, PUT | JSON | create returns `groupId` | CONFIRMED |
| `/api/routines/routine/{id}/status` | PUT | JSON with status | status check | CONFIRMED |
| `/api/phoenix` | GET | none | `ListNetworkDetailResponse` | CONFIRMED |
| `/api/phoenix/state` | POST read, PUT write | `stateRequests` array (read), entity control array (write) | `DeviceStates` / `SetEntityControlsResponse` | CONFIRMED |
| `/api/phoenix/appliance/{id}` | DELETE | none | `ApplianceDeletionResult` | CONFIRMED |
| `/api/phoenix/group/` | GET, POST, PUT, DELETE | serialized group | `ListApplianceGroupsResponse` | CONFIRMED |
| `/api/np/list-targets`, `/list-media-sessions`, `/media-session` | GET | query params via `addParameterToURL` | transformResponse | CONFIRMED |
| `/api/np/command` | POST | query `deviceSerialNumber;deviceType`, body not decoded | not decoded | method CONFIRMED |
| `/api/np/player`, `/api/np/queue` | GET | query params | not decoded | method CONFIRMED |
| `/api/notifications[/{id}]` | GET (`?cached=`), PUT, DELETE | PUT body not decoded | not decoded | method CONFIRMED |
| `/api/bootstrap` | GET | none | `authentication.customerEmail` and more | CONFIRMED |
| `/api/smarthome/v2/endpoints` | POST | body not decoded | `FindEndpointsResult` | CONFIRMED |
| `/api/smarthome/v1/presentation/devices/control` | GET | none | `BatchControlLayouts` | CONFIRMED |
| `/nexus/v1/graphql` | POST | `query` in body, optional operation variables | `body.data` | CONFIRMED |
| `/api/dnd/status`, `/schedule`, `/device-status-list` | PUT / GET | not decoded | not decoded | method CONFIRMED |
| `/api/namedLists*`, `/api/todos*`, `/api/activities*`, `/api/cards*` | per Appendix A | not decoded | not decoded | method CONFIRMED |

Counts: 615 descriptor entries with a CONFIRMED verb, 202 of them in the alexactl relevant groups (devices, behaviors, routines, phoenix, np, notifications, dnd, household, namedLists, todos, activities, cards, lemur, bluetooth, mobile push, skills, speakers). 25 alexactl path rows in section 5 were traced to call sites or descriptors. Bodies fully recovered at field level for 3 operations (ExecuteRoutine, POST phoenix state read field `stateRequests`, GraphQL setEndpointFeatures).

## 6. Corrections or additions to the spec

- Spec section 5 states that method and body were not recoverable. The method now is, for 615 paths (section 3).
- `/api/phoenix/state` read is POST (GetState), write is PUT (SetState). alexactl should confirm it uses POST for reads.
- `/api/behaviors/v2/automations` is GET (list), the CRUD set lives on `/api/behaviors/automations[/{id}]` (create POST, update PUT, delete DELETE, get GET). This matches the spec note that `/api/behaviors/v2/automations/{id}` is not a path.
- `Routines-Version` header value is `3.0.286155` and routines calls also send `x-amzn-TimezoneId` (answers an unknown listed in spec section 11). It is a client constant; whether the server enforces it is UNKNOWN.
- `/api/notifications` list is primarily GraphQL (`GET_NOTIFICATIONS_QUERY`) in this build.

## 7. Undecodable or not done

- Per path auth selection (cookie versus bearer) and the exact CSRF header/cookie name for general REST writes. Only the pieces in section 4.2 were found. The generic data service implementation (`dataService` class) was not located among 329k functions; the call sites only show its method names.
- Request body field names for automations (builders such as `buildThermostat...` and generic routine builders), notification create/update, `/api/np/command`, `/api/behaviors/preview`, `/api/behaviors/operation/validate`, `/api/devices/device` register, `/api/smarthome/v2/endpoints`, DND writes. Bodies are usually assembled across many small functions and spread operators, which a function-local disassembly read does not reconstruct without data flow tracing.
- Response field names beyond the device model, `automationId`, `groupId`, and `authentication.customerEmail`. Model classes exist for many responses (`deserialize` methods) and can be read individually with `rev/out/hd_fn.py show <id>`.
- `/v1/alerts/*` and `/api/communications/*` were not found in the descriptor table and were not traced.
- The decompiler pass (`hbc-decompiler`) was not run. Reading raw disassembly was sufficient for the paths above; a decompile of selected function ids (not the full bundle) is the suggested next step for body builders.
- The descriptor table says what the app declares, not what the server accepts for a customer cookie session.

## Appendix A. Descriptor table (all 615 entries)

Format: verb, uri, label, function id.

- GET  GetKidProfile #269066
- POST /api/accessibility StoreAccessibilityInfo #32628
- POST /api/activities/thumbs-down/{activityId} ThumbsUpDownActivity #32542
- DELETE /api/activities/{activityId} DeleteActivity #32542
- GET /api/activities/{activityId} GetActivity #32542
- GET /api/activities?startTime={startTime};endTime={endTime};size={size};offset={offset} GetActivities #32542
- DELETE /api/activity-dialog-item/{activityDialogItemId} DeleteActivityDialogItem #32542
- GET /api/activity-dialog-items?activityKey={activityKey} GetActivityDialogItems #32542
- GET /api/activity/privacy-link GetPrivacyLinks #32542
- GET /api/adaptive-volume GetAdaptiveVolumePreferences #236790
- POST /api/adaptive-volume UpdateAdaptiveVolumePreferences #236790
- GET /api/album-art/{referenceId}?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};screenWidth={screenWidth} GetAlbumArt #32540
- GET /api/amazon-music-benefits?customerId={customerId};deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} GetAmazonMusicBenefits #32563
- GET /api/amber/activation-code GetPandoraActivationCode #32600
- POST /api/amber/bookmark-song?mediaOwnerCustomerId={mediaOwnerCustomerId}; PandoraBookmarkSong #32600
- GET /api/amber/code-status GetPandoraCodeStatus #32600
- POST /api/amber/notify-sync-service NotifySyncServiceOfPandoraAssociation #32600
- POST /api/amber/queue-and-play?mediaOwnerCustomerId={mediaOwnerCustomerId};deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} PandoraQueueAndPlay #32600
- GET /api/amber/search?mediaOwnerCustomerId={mediaOwnerCustomerId};searchText={searchText} PandoraRadioSearch #32623
- DELETE /api/amber/station/?mediaOwnerCustomerId={mediaOwnerCustomerId};stationToken={stationToken};deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} PandoraDeleteStation #32621
- GET /api/amber/station/genre-stations?mediaOwnerCustomerId={mediaOwnerCustomerId} PandoraGetGenreStations #32621
- GET /api/amber/user-info GetPandoraUserInfo #32600
- GET /api/amber/user/stationlist?mediaOwnerCustomerId={mediaOwnerCustomerId};includeStationArtUrl={includeStationArtUrl};includeStationGenre={includeStationGenre};sortField={sortField};sortOrder={sortOrder};stationArtSize={stationArtSize} PandoraGetStationList #32622
- GET /api/app-version-info GetAppVersionInfo #32532
- POST /api/app-version-info UpdateAppVersionInfo #32532
- GET /api/ascending-alarm GetAscendingAlarmModelList #32564
- GET /api/ascending-alarm/{deviceSerialNumber} GetAscendingAlarmStatus #32564
- PUT /api/ascending-alarm/{deviceSerialNumber} SetAscendingAlarmStatus #32564
- GET /api/audible/audible-books?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};mediaOwnerCustomerId={mediaOwnerCustomerId} AudibleGetBooksInLibrary #32521
- POST /api/audible/queue-and-play AudibleQueueAndPlay #32521
- GET /api/audible/upsell/offer?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} GetAudibleUpsellOffer #32521
- POST /api/audible/upsell/offer?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} AcceptAudibleUpsellOffer #32521
- GET /api/authentication GetLoggedInCustomer #32563
- POST /api/authorizeLinkCode/{linkCode} AuthorizeLinkCode #32530
- GET /api/automations GetAutomations #32566
- POST /api/auxcontroller/{deviceType}/{deviceSerialNumber}/ports/{portId}/setDirection SetAuxPortDirection #32567
- GET /api/auxcontroller/{deviceType}/{deviceSerialNumber}/state GetAuxPortState #32567
- GET /api/available-kobe-score-types GetAvailablePhoneNumberTypes #32533
- GET /api/available-mid-field?deviceType={deviceType};softwareVersion={softwareVersion} GetAvailableMidFieldStates #32551
- GET /api/available-time-zones GetAvailableTimeZones #32568
- GET /api/available-time-zones-by-region GetAvailableTimeZonesByRegion #32568
- POST /api/background-image SetBackgroundImage #32569
- GET /api/background-image?deviceSerialNumber={deviceSerialNumber}&softwareVersion={softwareVersion}&deviceType={deviceType} GetHomescreenBackgroundImage #33067
- GET /api/background-image?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};softwareVersion={softwareVersion} GetBackgroundImage #32569
- GET /api/behaviors/actionDefinitions?skillId={skillId} GetBehaviorsActionDefinitions #32531
- POST /api/behaviors/automations CreateBehavior #32531
- GET /api/behaviors/automations/{automationId} GetBehavior #32531
- DELETE /api/behaviors/automations/{behaviorId} DeleteBehavior #32531
- PUT /api/behaviors/automations/{behaviorId} UpdateBehavior #32531
- GET /api/behaviors/automations?limit={limit};nextToken={nextToken} GetBehaviors #32531
- GET /api/behaviors/blacklist GetBlacklistedUtterances #32531
- GET /api/behaviors/devices GetBehaviorsDevices #32531
- GET /api/behaviors/entities?skillId={skillId} GetBehaviorsEntities #32531
- POST /api/behaviors/operation/validate BehaviorsValidateOperation #32531
- POST /api/behaviors/preview PreviewBehavior #32531
- GET /api/behaviors/skills GetBehaviorsSkills #32531
- GET /api/behaviors/triggers?skillId={skillId} GetBehaviorsTriggers #32531
- GET /api/behaviors/v2/skills GetBehaviorsSkillsV2 #32531
- POST /api/beta-feedback SubmitBetaFeedback #32589
- DELETE /api/bigos/conversation/{contact} MessagingDeleteConversation #32618
- GET /api/bigos/conversation/{contact} MessagingGetMessagesForConversation #32618
- POST /api/bigos/conversation/{contact}/mark-as-read MessagingMarkConversationAsRead #32618
- GET /api/bigos/conversations MessagingGetConversations #32618
- POST /api/bigos/get-supported-translation-languages/ MessagingGetSupportedTranslationLanguages #32618
- DELETE /api/bigos/message/{messageId} MessagingDeleteMessage #32618
- POST /api/bigos/pie-metrics MessagingGetMessagesCountForEachInGroup #32618
- POST /api/bigos/send-text MessagingSendTextMessage #32618
- GET /api/bigos/settings MessagingGetSettingsForCustomer #32619
- POST /api/bigos/settings MessagingSetSettingsForCustomer #32619
- POST /api/bigos/translate-message MessagingTranslateMessage #32618
- GET /api/bluetooth/async-sink-scan-results/{deviceType}/{deviceSerialNumber} GetAsyncBluetoothScanResults #32529
- POST /api/bluetooth/cancel-pairing-mode/{deviceType}/{deviceSerialNumber} CancelPairingMode #32529
- POST /api/bluetooth/cancel-scone-pairing/{deviceType}/{softwareVersion}/{deviceSerialNumber} CancelSconePairing #32529
- POST /api/bluetooth/disconnect-sink/{deviceType}/{deviceSerialNumber} DisconnectActiveBluetoothSink #32529
- POST /api/bluetooth/enable-pairing-mode/{deviceType}/{softwareVersion}/{deviceSerialNumber} EnablePairingMode #32529
- POST /api/bluetooth/forget-all-pairings/{deviceType}/{softwareVersion}/{deviceSerialNumber} ForgetAllPairings #32529
- POST /api/bluetooth/initiate-scan-for-sinks/{deviceType}/{deviceSerialNumber} AsyncScanForBluetoothSinks #32529
- POST /api/bluetooth/pair-scone/{deviceType}/{softwareVersion}/{deviceSerialNumber} PairScone #32529
- POST /api/bluetooth/pair-sink/{deviceType}/{deviceSerialNumber} PairBluetoothSink #32529
- POST /api/bluetooth/unpair-scone/{deviceType}/{softwareVersion}/{deviceSerialNumber} UnpairScone #32529
- POST /api/bluetooth/unpair-sink/{deviceType}/{deviceSerialNumber} UnpairBluetoothSink #32529
- GET /api/bluetooth?cached={cached} GetBluetoothStateList #32529
- GET /api/bootstrap BootstrapApp #32532
- POST /api/bulk-customer-cows BulkImportContactsForCustomer #32533
- POST /api/bulk-delete-customer-cows DeleteImportedContactsForCustomer #32533
- POST /api/calendar/access UpdateCalendarAccessPolicy #32527
- POST /api/calendar/account AssociateCalendarAccount #32527
- DELETE /api/calendar/event/delete DeleteEvent #32527
- PUT /api/calendar/{calendarIdFromUri} UpdateCalendarPreferences #32527
- PUT /api/calendarProviders/{calendarProvider}/alertRules/{id} UpdateCalendarAlertRule #32527
- GET /api/calendarProviders/{calendarProvider}/alertRules?customerId={customerId};accountId={accountId} GetCalendarAlertRules #32527
- DELETE /api/cards/{cardId} DeleteCard #32543
- GET /api/cards/{cardId} GetCard #32543
- GET /api/cards?beforeCreationTime={beforeCreationTime};limit={limit} GetCards #32543
- GET /api/celebrity/elf GetWalkenELFPreferences #32615
- POST /api/celebrity/elf UpdateWalkenELFPreferences #32615
- POST /api/cloudplayer/add-tracks-by-media?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};mediaOwnerCustomerId={mediaOwnerCustomerId} InsertPrimeTracksAndPublishCard #32535
- GET /api/cloudplayer/albums?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};artistName={artistName};albumName={albumName};genre={genre};alphaNum={alphaNum};nextToken={nextToken};bufferSize={bufferSize};reverseDirection={reverseDirection};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerAlbums #32535
- GET /api/cloudplayer/artists?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};alphaNum={alphaNum};bufferSize={bufferSize};reverseDirection={reverseDirection};nextToken={nextToken};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerArtists #32535
- GET /api/cloudplayer/genres?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};alphaNum={alphaNum};bufferSize={bufferSize};reverseDirection={reverseDirection};nextToken={nextToken};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerGenres #32535
- GET /api/cloudplayer/playlists/{playlistId}?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerPlaylist #32535
- GET /api/cloudplayer/playlists?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerPlaylists #32535
- GET /api/cloudplayer/prime-playlists?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerPrimePlaylists #32535
- POST /api/cloudplayer/queue-and-play?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};shuffle={shuffle};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerQueueAndPlay #32535
- GET /api/cloudplayer/search?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};category={category};query={query};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerPrefixSearch #32535
- GET /api/cloudplayer/smart-playlists?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerSmartPlaylists #32535
- GET /api/cloudplayer/tracks?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};size={size};offset={offset};artistName={artistName};albumName={albumName};genre={genre};albumArtistName={albumArtistName};alphaNum={alphaNum};nextToken={nextToken};bufferSize={bufferSize};reverseDirection={reverseDirection};mediaOwnerCustomerId={mediaOwnerCustomerId} CloudPlayerTracks #32535
- POST /api/communications/providers-address/v1/getCustomerAddressSuggestions?commsId={commsId} GetCustomerAddressSuggestions #219851
- POST /api/communications/providers-address/v1/getCustomerLocations?commsId={commsId} GetCustomerLocations #219851
- GET /api/communications/providers-away-mode/v1/settings?commsId={commsId};cspId={cspId} GetAwayModeSettings #219851
- DELETE /api/communications/providers-away-mode/v1/settings?commsId={commsId};geoFenceId={geoFenceId};cspId={cspId} DeleteAwayModeSettings #219851
- POST /api/communications/providers-away-mode/v1/settings?sif_profile=CommsAutomationService;commsId={commsId};cspId={cspId} UpdateAwayModeSettings #219851
- GET /api/communications/providers-devices?commsId={commsId} GetCommsDevices #219851
- POST /api/communications/providers-interactions?commsId={commsId} PostCustomerClickstreamData #219851
- GET /api/communications/providers-preferences/services/{serviceId}?commsId={commsId} GetServicePreference #32643
- POST /api/communications/providers-preferences/services/{serviceId}?commsId={commsId} SetServicePreference #32643
- POST /api/communications/providers/{cspId}/emergency-address/v1/addressManagementUri?commsId={commsId} GetAddressManagementUri #219851
- DELETE /api/communications/providers/{cspId}/emergency-address/v1/deleteLocation?commsId={commsId};locationId={locationId} DeleteLocation #219851
- POST /api/communications/providers/{cspId}/emergency-address/v1/updateLocation?sif_profile=CommsAppProxyService_NA;commsId={commsId} UpdateLocation #219851
- GET /api/communications/providers/{cspId}/emergency-address/v1/validate?commsId={commsId} GetCspEmergencyAddressStatus #219851
- POST /api/communications/providers/{cspId}/emergency-address/v1/validate?commsId={commsId} ValidateCspEmergencyAddress #219851
- GET /api/communications/providers/{cspId}/linking-state GetCspLinkingState #284854
- POST /api/communications/providers/{cspId}/preferences/devices/{deviceId}?commsId={commsId} SetCspPreferenceForDevice #32643
- GET /api/communications/providers/{cspId}/preferences/devices?commsId={commsId} GetCspPreferenceForDevices #32643
- GET /api/communications/providers/{cspId}/preferences/geofence?commsId={commsId} GetGeofencePreference #219851
- POST /api/communications/providers/{cspId}/preferences/geofence?commsId={commsId} SetGeofencePreference #219851
- POST /api/communications/providers/{cspId}/preferences/initialize?commsId={commsId} InitializeCspPreference #32643
- GET /api/communications/providers/{cspId}/preferences?commsId={commsId} GetCspPreference #32643
- POST /api/communications/providers/{cspId}/preferences?commsId={commsId} SetCspPreference #32643
- GET /api/communications/providers/{cspId}/preferencesV2/{preferenceKey}?commsId={commsId} GetCspPreferenceV2 #236720
- POST /api/communications/providers/{cspId}/preferencesV2/{preferenceKey}?commsId={commsId} GetCspPreferenceV2 #236720
- DELETE /api/communications/providers/{cspId}?commsId={commsId} UnlinkCsp #32642
- GET /api/communications/providers/{cspId}?commsId={commsId} GetCsp #32642
- GET /api/communications/providers?commsId={commsId} ListCsp #32642
- GET /api/content-skills GetContentSkills #32575
- GET /api/content-skills/enabled-feeds GetContentEnabledFeeds #32575
- POST /api/content-skills/enabled-feeds SetContentEnabledFeeds #32575
- GET /api/cook/{id} GetCall #32571
- PUT /api/cook/{id} UpdateCall #32571
- GET /api/countries GetCountries #32532
- GET /api/country GetCustomerCountry #32532
- POST /api/country SetCustomerCountry #32532
- PUT /api/country-code/{deviceId}/{deviceType} SetCountryCode #32550
- GET /api/customer-aor/{commsId} GetAORForCommsId #32533
- GET /api/customer-cooking-preferences GetCustomerCookingPreferences #32577
- POST /api/customer-cooking-preferences UpdateCustomerCookingPreferences #32577
- GET /api/customer-cows GetContactsForCustomer #32533
- POST /api/customer-cows CreateContactForCustomer #32533
- POST /api/customer-cows-cmid CreateContactForCommsId #32533
- GET /api/customer-cows-cmid/{ownerCommsId} GetContactsByCommsId #32533
- DELETE /api/customer-cows/{cowId} DeleteContactForCustomer #32533
- PUT /api/customer-cows/{cowId} UpdateContactForCustomer #32533
- GET /api/customer-glik-info/{countryCode}/{localPhoneNumber} GetCommsIdentityByPhoneNumer #32574
- GET /api/customer-kobe-info GetCustomerContactInformation #32533
- POST /api/customer-kobe-info SetCustomerContactInformation #32533
- GET /api/customer-preferences GetCustomerPreferences #32532
- POST /api/customer-preferences UpdateCustomerPreferences #32532
- GET /api/customer-prime-music-benefits?customerId={customerId} GetCustomerPrimeMusicBenefits #32563
- GET /api/customer-status GetCustomerStatus #32532
- POST /api/customer-status UpdateCustomerStatus #32532
- GET /api/daily-briefing/channel-groups GetDailyBriefingChannelGroups #32579
- GET /api/daily-briefing/enabled-channels GetDailyBriefingEnabledChannels #32579
- POST /api/daily-briefing/enabled-channels UpdateDailyBriefingEnabledChannels #32579
- GET /api/default-provider-preferences GetDefaultProviderPreferences #32580
- POST /api/detect-first-run-devices DetectFirstRunDevices #32550
- GET /api/device-accounts/{deviceAccountId}/restricted-mode-policies GetRestrictDeviceAccessPolicy #32539
- POST /api/device-accounts/{deviceAccountId}/restricted-mode-policies CreateRestrictDeviceAccessPolicy #32539
- PUT /api/device-accounts/{deviceAccountId}/restricted-mode-policies/{policyId} UpdateRestrictDeviceAccessPolicy #32539
- GET /api/device-comms-feature-availability/{deviceType}/{deviceId}?feature={features} GetDeviceCommsFeatureAvailability #32581
- GET /api/device-comms/{deviceType}/{deviceId} GetDeviceCommsAvailabilitySetting #32581
- PUT /api/device-comms/{deviceType}/{deviceId} SetDeviceCommsAvailabilitySetting #32581
- GET /api/device-hello?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} SayDeviceSelectionPrompt #32545
- GET /api/device-locale/{deviceId}/{deviceType} GetDeviceLocale #32550
- PUT /api/device-locale/{deviceSerialNumber}/{deviceType} SetDeviceLocale #32550
- GET /api/device-notification-state GetDeviceNotificationStateList #32548
- GET /api/device-notification-state/{deviceType}/{softwareVersion}/{deviceSerialNumber} GetDeviceNotificationState #32548
- PUT /api/device-notification-state/{deviceType}/{softwareVersion}/{deviceSerialNumber} SetDeviceNotificationState #32548
- POST /api/device-preferences/set-default SetDefaultDevicePreferences #32550
- PUT /api/device-preferences/{id} SetDevicePreferences #32550
- GET /api/device-preferences?cached={cached} GetDevicePreferencesList #32550
- PUT /api/device-time-zone/{deviceId}/{deviceType} SetDeviceTimeZone #32550
- GET /api/device-wifi-details?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} GetDeviceWifiDetails #32549
- GET /api/device/incoming-call-ringer-mode/{deviceType}/{deviceSerialNumber} GetIncomingCallRingerMode #32582
- PUT /api/device/incoming-call-ringer-mode/{deviceType}/{deviceSerialNumber} SetIncomingCallRingerMode #32582
- GET /api/device/op-mode?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber} GetDeviceOpMode #32582
- POST /api/device/op-mode?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber} SetDeviceOpMode #32582
- GET /api/device/redirect-to-freetime-oobe?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber} ShouldRedirectToFreeTimeOOBE #32582
- GET /api/device?deviceType={deviceType}&deviceSerialNumber={deviceSerialNumber} GetBakerStatus #32549
- GET /api/device?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber} GetDeviceOpModeV1 #32582
- GET /api/devices-settings/v1/efdDevices GetEFDDevices #33060
- GET /api/devices-settings/v1/get-cards/{deviceAccountId} GetCardDetails #33058
- PUT /api/devices-v2/{deviceTypeGroup}/{deviceSerialNumber} UpdateDeviceV2 #32549
- GET /api/devices-v2/{deviceTypeGroup}?cached={cached} GetDevicesV2 #32549
- POST /api/devices/app RegisterApp #32549
- POST /api/devices/device RegisterDevice #32549
- DELETE /api/devices/device/{serialNumber}?deviceType={deviceType} DeregisterDevice #32549
- PUT /api/devices/{deviceTypeGroup}/{serialNumber} UpdateDevice #32549
- DELETE /api/devices/{deviceTypeGroup}/{serialNumber}?deviceType={deviceType} DeregisterDevice #32549
- GET /api/devices/{deviceTypeGroup}?cached={cached} GetDevices #32549
- GET /api/dnd/device-status-list DoNotDisturbGetDeviceStatusList #32553
- PUT /api/dnd/schedule DoNotDisturbPutSchedule #32553
- GET /api/dnd/schedule?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber} DoNotDisturbGetSchedule #32553
- PUT /api/dnd/status DoNotDisturbPutStatus #32553
- GET /api/dnd/status?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber} DoNotDisturbGetStatus #32553
- GET /api/earcon/states/{deviceType}/{softwareVersion}/{deviceSerialNumber} GetEarconStates #32584
- PUT /api/earcon/states/{deviceType}/{softwareVersion}/{deviceSerialNumber} SetEarconStates #32584
- GET /api/ebooks/library?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};nextToken={nextToken};mediaOwnerCustomerId={mediaOwnerCustomerId};supported={supported} EBottsGetBooksInLibrary #32554
- POST /api/ebooks/queue-and-play EBottsQueueAndPlay #32554
- GET /api/echo-connect-dialing-preferences/{deviceId}/{deviceType} GetEchoConnectDialingPreferences #32585
- PUT /api/echo-connect-dialing-preferences/{deviceId}/{deviceType} SetEchoConnectDialingPreferences #32585
- POST /api/enrollment/delete?speakerId={speakerId} DeleteEnrollmentData #32544
- POST /api/enrollment/finish?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};deviceAccountId={deviceAccountId};streamId={streamId};promptText={promptText};dateRecorded={dateRecorded};speakerId={speakerId};commsId={commsId};locale={locale} FinishEnrollment #32544
- GET /api/enrollment/getMicrophoneState?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} GetMicrophoneState #32544
- GET /api/enrollment/getUserImplicitEligibility GetUserImplicitEligibility #32544
- DELETE /api/enrollment/knowledge/item?personId={personId};entityId={entityId};entityType={entityType} RemoveKnowledgeItem #269753
- POST /api/enrollment/knowledge/item?personId={personId};entityId={entityId};entityType={entityType} UpdateKnowledgeItem #269741
- GET /api/enrollment/knowledge/item?personId={personId};entityId={entityId};entityType={entityType};marketplaceId={marketplaceId};defaultsEnabled={defaultsEnabled};locale={locale} GetKnowledgeItem #269750
- POST /api/enrollment/knowledge/list?personId={personId};groupSize={groupSize};locale={locale};categoryPaths={categoryPaths};nextToken={nextToken} ListKnowledgeItems #269774
- GET /api/enrollment/knowledge/search?personId={personId};entityQuery={entityQuery};locale={locale};nextToken={nextToken};maxResults={maxResults}; SearchKnowledgeItems #269756
- GET /api/enrollment/namePronunciations?personIdV2={personIdV2};nameType={nameType};dsn={dsn};deviceType={deviceType};locale={locale};defaultOnly={defaultOnly} GetNamePronunciations #269697
- POST /api/enrollment/process?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};streamId={streamId};promptText={promptText};speakerId={speakerId};locale={locale} ProcessPromptEnrollment #32544
- GET /api/enrollment/pronunciations?spellingType={spellingType};textInput={textInput};dsn={dsn};deviceType={deviceType};locale={locale};defaultOnly={defaultOnly} GetPronunciations #269726
- GET /api/enrollment/scripts?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};softwareVersion={softwareVersion};promptCount={promptCount};locale={locale};firstName={firstName} GetEnrollmentPrompts #32544
- POST /api/enrollment/setOptOutStatus?isUserOptedOut={isUserOptedOut} SetOptOutStatus #32544
- GET /api/enrollment/start?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};promptText={promptText};speakerUUID={speakerUUID} StartPromptEnrollment #32544
- POST /api/enrollment/startSession?personId={personId} StartEnrollmentSession #32544
- POST /api/enrollment/stop?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} StopPromptEnrollment #32544
- GET /api/entitled-skills?skillTypes={skillTypes} GetEntitledSkillsBySkillTypes #32586
- GET /api/eon/householdaccounts GetHouseholdCalendarAccounts #32527
- GET /api/equalizer/enabled/{deviceSerialNumber}/{deviceType} GetEqualizerEnabled #33061
- GET /api/external-auth/link-url?provider={providerName};service={serviceName} GetLinkURL #32595
- GET /api/external-auth/unlink?provider={providerName};service={serviceName};accountId={accountId} UnlinkAccount #32595
- GET /api/feature-alert GetFeatureAlertStatus #32552
- POST /api/feature-alert DismissFeatureAlert #32552
- GET /api/feature-alert-content GetFeatureAlertContent #32552
- GET /api/feature-alert-location GetFeatureAlertUrl #32552
- GET /api/feedback-categories GetFeedbackCategories #32589
- GET /api/follow-x/categories/FINANCE/favorites GetCategoryFavoriteEntities #235013
- POST /api/follow-x/categories/FINANCE/favorites AddFavoriteEntities #235013
- POST /api/follow-x/categories/FINANCE/favorites/unfollow RemoveFavoriteEntities #235013
- GET /api/follow-x/categories/FINANCE/favorites/{entityId} GetFavoriteEntityInformation #235013
- PUT /api/follow-x/categories/FINANCE/favorites/{entityId} UpdateEntityNotifications #235013
- GET /api/follow-x/categories/FINANCE/search?q={searchString} SearchCategoryEntities #235013
- GET /api/follow-x/categories/SPORTS/favorites GetCategoryFavoriteEntities #234820
- POST /api/follow-x/categories/SPORTS/favorites AddFavoriteEntities #234820
- POST /api/follow-x/categories/SPORTS/favorites/unfollow RemoveFavoriteEntities #234820
- GET /api/follow-x/categories/SPORTS/favorites/{entityId} GetFavoriteEntityInformation #234820
- PUT /api/follow-x/categories/SPORTS/favorites/{entityId} UpdateEntityNotifications #234820
- GET /api/follow-x/categories/SPORTS/search?q={searchString} SearchCategoryEntities #234820
- GET /api/followupnotifications/preferences GetFollowupAnswersNotificationPreferences #32590
- POST /api/followupnotifications/preferences UpdateFollowupAnswersNotificationPreferences #32590
- GET /api/gadgets/{deviceType}/{deviceSerialNumber}/device-gadgets?locale={locale} GetGadgetsForDevice #32591
- GET /api/gadgets/{deviceType}/{deviceSerialNumber}/status GetGadgetsStateForDevice #32591
- GET /api/get-available-countries-for-connect GetAvailableCountriesForEchoConnect #32550
- GET /api/get-customer-pfm GetCustomerPreferredMarketplace #32532
- GET /api/get-languages GetAvailableLanguages #32532
- GET /api/get-supported-device-address-countries?customerId={customerId} GetSupportedDeviceAddressCountries #32603
- POST /api/gotham/queue-and-play?mediaOwnerCustomerId={mediaOwnerCustomerId};deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};seed={seed};stationName={stationName} PrimeStationQueueAndPlay #32626
- POST /api/ground-truthing/annotation AnnotateUtteranceData #32526
- PUT /api/ground-truthing/utterances/update-name UpdateSpeakerNameForUtterance #32526
- GET /api/ground-truthing/utterances?speakerUUID={speakerUUID};deviceNamespace={deviceNamespace} GetUtteranceDataForSpeaker #32526
- GET /api/ground-truthing?personId={personId} GetGroundTruthingData #32526
- GET /api/healthAndWellness/v1/data?types={types};from={from};to={to};timeZone={timeZone};detail={detail};providers={providers};maxResults={maxResults} GetHealthData #322418
- GET /api/healthAndWellness/v1/data?types={types};from={from};to={to};timeZone={timeZone};detail={detail};providers={providers};maxResults={maxResults};nextToken={nextToken} GetHealthData #322418
- GET /api/healthAndWellness/v1/providers GetHealthAndWellnessProviders #157139
- GET /api/healthAndWellness/v1/providers/{skillId}/dataTypes GetAvailableDataTypesForProvider #322718
- GET /api/help/{topicId} GetTopicContent #32605
- GET /api/home?beforeCreationTime={beforeCreationTime};afterCreationTime={afterCreationTime};limit={limit} GetHomeFeed #32593
- GET /api/household GetHouseholdCustomerData #32570
- GET /api/household/CSRFToken?householdOperationName={householdOperationName};sessionId={sessionId};directedId={directedId} GetCSRFToken #32570
- POST /api/household/removeUser RemoveUserFromHousehold #32570
- GET /api/iheartradio/code-status?code={code} CheckIHeartCode #32534
- GET /api/iheartradio/custom-stations?mediaOwnerCustomerId={mediaOwnerCustomerId} IHeartGetCustomStations #32534
- GET /api/iheartradio/favorites?limit={limit};mediaOwnerCustomerId={mediaOwnerCustomerId} IHeartGetFavorites #32534
- GET /api/iheartradio/live-radio-genres IHeartListLiveRadioGenres #32534
- GET /api/iheartradio/live-radio-states-cities IHeartGetLiveRadioStatesAndCities #32534
- GET /api/iheartradio/live-streams IHeartGetLiveStreams #32534
- GET /api/iheartradio/market?zipCode={zipCode};mediaOwnerCustomerId={mediaOwnerCustomerId} IHeartGetMarket #32534
- POST /api/iheartradio/notify-sync-service NotifySyncServiceOfAssociation #32534
- GET /api/iheartradio/preferences IHeartGetPreferences #32534
- POST /api/iheartradio/preferences IHeartSavePreferences #32534
- POST /api/iheartradio/queue-and-play-custom-station IHeartQueueAndPlayCustomStation #32534
- POST /api/iheartradio/queue-and-play-live-station IHeartQueueAndPlayLiveStation #32534
- POST /api/iheartradio/queue-and-play-seeded-station IHeartQueueAndPlaySeededStation #32534
- POST /api/iheartradio/queue-and-play-talk IHeartQueueAndPlayTalk #32534
- GET /api/iheartradio/registration-code GetIHeartCode #32534
- GET /api/iheartradio/search?query={query};mediaOwnerCustomerId={mediaOwnerCustomerId} IHeartSearch #32534
- GET /api/iheartradio/talk-categories IHeartGetTalkCategories #32534
- GET /api/iheartradio/talk-category?categoryId={categoryId} IHeartGetTalkCategory #32534
- GET /api/iheartradio/talk-show?showId={showId};offset={offset};size={size} IHeartGetTalkShow #32534
- GET /api/iheartradio/talk-themes IHeartGetTalkThemes #32534
- POST /api/iheartradio/update-radio-queue-variety IHeartUpdateRadioQueueVariety #32534
- GET /api/iheartradio/user-live-stations?mediaOwnerCustomerId={mediaOwnerCustomerId} IHeartGetUserLiveStations #32534
- GET /api/imdb/trailervideos?titleId={titleId} GetMovieTrailerVideos #32597
- GET /api/isFreeTimeModeSupported?deviceType={deviceType} IsFreeTimeModeSupported #32582
- GET /api/kedevice?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber} IsKEDevice #32582
- PUT /api/landline-number/{deviceId}/{deviceType} SetLandlineNumber #32550
- GET /api/lemur/access?clusterType={clusterType} RetrieveGroupFeatureAccess #32537
- GET /api/lemur/bondedCandidates?dsn={dsn};deviceType={deviceType} RetrieveBondedClusterCandidates #32537
- GET /api/lemur/conspiracy RetrieveVisibilityGraph #32537
- GET /api/lemur/conspiracy2 RetrieveVisibilityGraphWithDeviceLanInfoRefreshed #32537
- GET /api/lemur/provider/ GetMusicProvider #32537
- GET /api/lemur/refreshBondedCandidates RetrieveBondedClusterCandidates #32537
- GET /api/lemur/refreshVisibilityGraphV2?clusterId={clusterId} RetrieveVisibilityGraphWithDeviceLanInfoRefreshedV2 #32537
- GET /api/lemur/smarthome/namelist/ GetSmartHomeNameList #32537
- POST /api/lemur/tail/ CreateCluster #32537
- DELETE /api/lemur/tail/{clusterId} DeleteCluster #32537
- PUT /api/lemur/tail/{clusterId} UpdateCluster #32537
- POST /api/lemur/tailmembers/ RetrieveClustersForDevice #32537
- GET /api/lemur/viabilityStatus?requestId={requestId} GetClusterViabilityTestStatus #32537
- GET /api/lemur/visibilityGraphV2?clusterId={clusterId} RetrieveVisibilityGraphV2 #32537
- GET /api/lemur/whitelistedDevices?dsn={dsn};deviceType={deviceType};clusterType={clusterType} GetWhiteListedDevices #32537
- GET /api/lemur?tupleInLemur={displayTupleInWHACluster}&clusterType={clusterType} RetrieveClusterInfoForUser #32537
- GET /api/lists/fetchUserPreference FetchDiscoverPopUpUserPreference #32558
- GET /api/lists/linkedPartners GetLinkedPartners #32558
- GET /api/lists/listPartners GetListPartners #32558
- POST /api/lists/userPreference SaveDiscoverPopUpUserPreference #32558
- GET /api/local-voice-setting?deviceAccountId={deviceAccountId} GetLocalVoiceSetting #32596
- POST /api/local-voice-setting?deviceAccountId={deviceAccountId};mode={mode} SetLocalVoiceSetting #32596
- POST /api/log-upload LogUpload #32617
- POST /api/media/favorite-content FavoriteContent #32540
- GET /api/media/historical-queue?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};timeStamp={timeStamp};size={size};offset={offset};currentQueueId={currentQueueId};imageWidth={imageWidth} GetHistoricalMediaQueue #32540
- POST /api/media/play-historical-queue PlayHistoricalMediaQueue #32540
- POST /api/media/play-it-again PlayItAgain #32540
- POST /api/media/preference ExpressMediaPreference #32540
- GET /api/media/provider-capabilities GetProviderCapabilities #32540
- GET /api/media/provider-contenttype-capabilities GetProviderContentTypeCapabilities #32540
- GET /api/media/queue?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};applicationId={applicationId};offset={offset};size={size} GetNowPlayingQueue #32540
- POST /api/media/radio CreateStation #32540
- POST /api/media/scan-content ScanContent #32540
- GET /api/media/state?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} GetDevicePlayerState #32540
- GET /api/media/state?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};shuffling={shuffling};queueId={queueId};firstIndex={firstIndex};lastIndex={lastIndex};screenWidth={screenWidth} GetPlayerState #32540
- POST /api/media/thumbs-down ThumbsDown #32540
- POST /api/media/thumbs-up ThumbsUp #32540
- POST /api/metrics-batch AddMetricsBatch #32524
- POST /api/metrics/start-end?operation={operation};startValue={startValue};endValue={endValue} AddMetricWithStartEnd #32524
- POST /api/metrics?operation={operation};key={key};value={value} AddMetric #32524
- GET /api/mobilepushnotifications/getpermissions/{deviceId} GetPermissions #32601
- POST /api/mobilepushnotifications/register RegisterMobileEndpoint #32601
- POST /api/mobilepushnotifications/registerWithDMPS RegisterMobileEndpointWithDMPS #32601
- POST /api/mobilepushnotifications/setpermission SetPermission #32601
- POST /api/mobilepushnotifications/unregister UnregisterMobileEndpoint #32601
- POST /api/mobilepushnotifications/unregisterWithDMPS UnregisterMobileEndpointWithDMPS #32601
- POST /api/mp/enroll AssociateCustomerWithMPUser #32528
- GET /api/mp/list?MaxResults={MaxResults};NextToken={NextToken} ListMPUsersForCustomer #32528
- POST /api/mp/unenroll DisassociateCustomerFromMPUser #32528
- POST /api/mss/ getBasicSubscriptions #226667
- POST /api/mss/ retrieveSubscriptions #226772
- GET /api/music-account-details?serviceName={serviceName} GetHouseholdMusicAccountDetails #32540
- GET /api/music-household GetMusicHouseholdRelationships #32598
- GET /api/music-settings/castLocalDiscovery GetCastLocalDiscoverySettings #226072
- POST /api/music-settings/castLocalDiscovery UpdateCastLocalDiscoverySettings #226072
- GET /api/music-settings/move-with-me-eligibility GetMoveWithMeFeatureEligibility #227158
- GET /api/music/curated RetrieveCuratedMusicProviders #32576
- GET /api/music/defaults GetCuratedProviderPreferences #32576
- GET /api/music/settings RetrieveEnabledMusicProviders #32576
- POST /api/namedLists CreateNamedList #32538
- GET /api/namedLists/{listIds}/items?startTime={startTime};endTime={endTime};completed={completed};queryUpdateTime={queryUpdateTime} GetNamedListItems #32538
- DELETE /api/namedLists/{listId} DeleteNamedList #32538
- GET /api/namedLists/{listId} GetNamedList #32538
- PUT /api/namedLists/{listId} UpdateNamedList #32538
- POST /api/namedLists/{listId}/item CreateNamedListItem #32538
- DELETE /api/namedLists/{listId}/item/{itemId} DeleteNamedListItem #32538
- GET /api/namedLists/{listId}/item/{itemId} GetNamedListItem #32538
- PUT /api/namedLists/{listId}/item/{itemId} UpdateNamedListItem #32538
- GET /api/namedLists?archived={archived} GetNamedLists #32538
- GET /api/news/notifications/enabledProviders GetEnabledProvidersForNewsNotifications #308497
- GET /api/news/notifications/settings GetNewsNotificationSettings #308497
- POST /api/news/notifications/settings SetNewsNotificationSettings #308497
- PUT /api/notification/default-sound SetDefaultNotificationSound #32548
- GET /api/notification/default-sound?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber};notificationType={notificationType} GetDefaultNotificationSound #32548
- GET /api/notification/sounds?deviceType={deviceType};deviceSerialNumber={deviceSerialNumber};softwareVersion={softwareVersion} GetNotificationSounds #32548
- DELETE /api/notifications/{notificationId} DeleteNotification #32548
- GET /api/notifications/{notificationId} GetNotification #32548
- PUT /api/notifications/{notificationId} UpdateNotification #32548
- GET /api/notifications?cached={cached} GetNotifications #32548
- POST /api/np/command?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} NPExecuteCommand #32620
- GET /api/np/player?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};screenWidth={screenWidth};lemurId={lemurId};lemurDeviceType={lemurDeviceType} NPGetPlayerInfo #32620
- GET /api/np/queue?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};lemurId={lemurId};lemurDeviceType={lemurDeviceType};offset={offset};size={size};pagingToken={pagingToken} NPGetPlayQueue #32620
- GET /api/oobe/screens GetOOBEScreens #32599
- GET /api/partner-authorization/details?applicationDomain={applicationDomain} GetPartnerDetailsForCustomer #32556
- GET /api/partner-authorization/oauth2-request-uri?applicationDomain={applicationDomain};partnerId={partnerId} GetOAuth2AuthorizationRequestUri #32556
- GET /api/partner-authorization/redirect-to-partner-authorization-uri?applicationDomain={applicationDomain};partnerId={partnerId} RedirectToPartnerAuthorizationUri #32556
- GET /api/partner-authorization/revoke?applicationDomain={applicationDomain};partnerId={partnerId} RevokeOAuth2Authorization #32556
- POST /api/person/preferences SetPksPreferenceForPerson #65533
- GET /api/person/preferences?principalType={principalType};preferenceKey={preferenceKey} GetPksPreferenceForPerson #65533
- POST /api/person/settings?principalType={principalType};principalId={principalId};settingKey={settingKey};settingValue={settingValue} SetSettingsForPerson #65533
- POST /api/person/settings?principalType={principalType};principalId={principalId};settingKey={settingKey};settingValue={settingValue} SetSettingForPerson #232754
- GET /api/person/settings?principalType={principalType};principalId={principalId};settingKeys={settingKeys} GetSettingsForPerson #65533
- GET /api/personality/v1/getstyle/{deviceAccountId} GetAvailableStyles #33063
- POST /api/personality/v1/setstyle SetActiveStyle #33063
- DELETE /api/personalmemory/{memoryId}/{version} DeleteMemory #32547
- PUT /api/personalmemory/{memoryId}/{version} UpdateMemory #32547
- DELETE /api/phoenix/ DeleteNetworkDetail #32536
- GET /api/phoenix/ ListNetworkDetail #32536
- POST /api/phoenix/alias/ CreateAlias #32536
- DELETE /api/phoenix/alias/{aliasId} DeleteAlias #32536
- PUT /api/phoenix/alias/{aliasId} UpdateAlias #32536
- DELETE /api/phoenix/appliance/{applianceId} DeleteAppliance #32536
- PUT /api/phoenix/appliance/{applianceId}/enablement SetApplianceEnablement #32536
- PUT /api/phoenix/appliance/{targetEntityId}/preference UpdateApplianceCustomerPreference #32536
- PUT /api/phoenix/appliances/type SetCustomApplianceType #32536
- POST /api/phoenix/discovery StartApplianceDiscovery #32536
- GET /api/phoenix/group/ ListApplianceGroups #32536
- POST /api/phoenix/group/ CreateApplianceGroup #32536
- DELETE /api/phoenix/group/{groupId} DeleteApplianceGroup #32536
- PUT /api/phoenix/group/{groupId} UpdateApplianceGroup #32536
- POST /api/phoenix/reset PhilipsReset #32536
- POST /api/phoenix/state GetState #32536
- PUT /api/phoenix/state SetState #32536
- PUT /api/phoenix/v2/appliance/{applianceId}/enablement SetApplianceEnablementV2 #32536
- GET /api/photos/get-profile?provider={provider} GetPhotosUserProfile #180292
- POST /api/photos/link-account LinkPhotosAccount #180292
- POST /api/photos/unlink-account UnlinkPhotosAccount #180292
- DELETE /api/poptart/default-device DeleteLiveTvDefaultDevice #32546
- GET /api/poptart/default-device GetLiveTvDefaultDevice #32546
- POST /api/poptart/default-device SetLiveTvDefaultDevice #32546
- PUT /api/preview/enroll/addressId SaveShippingAddressIdForPilot #32561
- GET /api/preview/enroll/addresses/{token} GetAllAddressesOfCustomerForPilot #32561
- PUT /api/preview/enroll/complete/{token} EnrollIntoPilot #32555
- GET /api/preview/enroll/nda/{token} GetPilotsEnrollmentNda #32555
- PUT /api/preview/enroll/nda/{token} SubmitPilotsEnrollmentNdaSigned #32555
- GET /api/preview/enroll/questionnaire/{token} GetPilotsEnrollmentQuestionnaire #32555
- PUT /api/preview/enroll/questionnaire/{token} SubmitPilotsEnrollmentQuestionnaireAnswers #32555
- GET /api/preview/enroll/welcome/{token} GetPilotsEnrollmentWelcomeMessage #32555
- GET /api/preview/unenroll/complete/{pool} GetUnenrollMessage #32555
- PUT /api/preview/unenroll/complete/{pool} UnenrollFromPilot #32555
- POST /api/prime/accept-prime-free-trial-offer AcceptPrimeFreeTrialOffer #32523
- GET /api/prime/get-prime-free-trial-eligibility GetPrimeFreeTrialEligibility #32523
- GET /api/prime/get-prime-free-trial-offer?locationID={locationID} GetPrimeFreeTrialOffer #32523
- GET /api/prime/prime-playlist-browse-nodes?mediaOwnerCustomerId={mediaOwnerCustomerId};deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};obfuscatedMarketplaceId={obfuscatedMarketplaceId} PrimePlaylistBrowseNodes #32625
- POST /api/prime/prime-playlist-queue-and-play?mediaOwnerCustomerId={mediaOwnerCustomerId};deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};asin={asin} PrimePlaylistQueueAndPlay #32625
- GET /api/prime/prime-playlists-by-browse-node?mediaOwnerCustomerId={mediaOwnerCustomerId};deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};browseNodeId={browseNodeId};obfuscatedMarketplaceId={obfuscatedMarketplaceId} PrimePlaylistsByBrowseNode #32625
- GET /api/prime/prime-sections?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};mediaOwnerCustomerId={mediaOwnerCustomerId};obfuscatedMarketplaceId={obfuscatedMarketplaceId} PrimeStationListSections #32626
- POST /api/primetest/offer AcceptMusicOffer #32522
- GET /api/primetest/offer?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} GetMusicOffer #32522
- GET /api/primetest/status?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType} HasHawkfireMembership #32522
- GET /api/privacy/kid-skills-status GetKidSkillsStatus #32594
- POST /api/privacy/kid-skills-status SetKidSkillsStatus #32594
- PUT /api/provider-preference/{deviceId}/{deviceType} SetProviderPreference #32550
- GET /api/provider-preferences GetProviderPreferences #32580
- POST /api/provider-preferences UpdateProviderPreferences #32580
- POST /api/provision-cow-id ProvisionCommsUser #32533
- PUT /api/provision-kobe-score ProvisionPhoneNumber #32533
- PUT /api/reset-device/set_factory_reset SetFactoryResetDevice #32549
- GET /api/resolve-device-address-v2?address1={address1};address2={address2};address3={address3};city={city};county={county};state={state};countryCode={countryCode};postalCode={postalCode} ResolveDeviceAddressV2 #219851
- GET /api/resolve-device-address-v2?customerId={customerId};address1={address1};address2={address2};address3={address3};city={city};county={county};state={state};countryCode={countryCode};postalCode={postalCode} ResolveDeviceAddressV2 #32603
- GET /api/resolve-device-address?deviceAddress={deviceAddress};devicePostalCode={devicePostalCode};customerId={customerId} ResolveDeviceAddress #32603
- GET /api/response-modulation-preferences GetResponseModulationCustomerPreferences #236790
- POST /api/response-modulation-preferences SetResponseModulationCustomerPreferences #236790
- POST /api/salmon/link SpotifyLink #32627
- GET /api/salmon/preferences SpotifyGetPreferences #32627
- POST /api/salmon/unlink SpotifyUnlink #32627
- POST /api/say-name/{speakerId} SayMyName #32545
- GET /api/server-image?serverImageReference={serverImageReference} GetServerImage #32540
- POST /api/set-customer-cor SetCustomerCountryOfResidence #32532
- POST /api/set-customer-pfm SetCustomerPreferredMarketplace #32532
- POST /api/set-mid-field SetMidFieldState #32551
- GET /api/settings/autoplay GetAutoplayPreferences #226144
- POST /api/settings/autoplay UpdateAutoplayPreferences #226144
- GET /api/settings/batchGet?key={key1}&key={key2} GetSettings #225833
- GET /api/settings/batchGet?key={whisperModeKey}&key={adaptiveVolumekey} GetSettings #225834
- POST /api/settings/consentAdsCookie UpdateAdsCookieConsentPreferences #306599
- GET /api/settings/kindle-assistive-reader GetKindleAssistiveReaderPreferences #237821
- POST /api/settings/kindle-assistive-reader UpdateKindleAssistiveReaderPreferences #237821
- GET /api/settings/media/automatic-playback-movement?personId={personId} GetAlwaysMoveWithMePreferences #227149
- POST /api/settings/media/automatic-playback-movement?personId={personId} UpdateAlwaysMoveWithMePreferences #227149
- GET /api/settings/music/explicit GetExplicitPreferences #32587
- PUT /api/settings/music/explicit/{preferenceType}/{enabled} UpdateExplicitPreferences #32587
- GET /api/settings/notification/shopping GetShoppingNotificationPreferences #32602
- GET /api/settings/notification/shopping/authorized-speakers GetAuthorizedSpeakers #32532
- PUT /api/settings/notification/shopping/{notificationType}/{enabled} UpdateShoppingNotificationPreferences #32602
- GET /api/settings/personalities GetEnabledWalkenPersonalities #236790
- GET /api/settings/sidewalk-location-sharing GetSidewalkLocationSharingPreferences #33062
- POST /api/settings/sidewalk-location-sharing UpdateSidewalkLocationSharingPreferences #33062
- GET /api/settings/sidewalk-mode GetSidewalkModePreferences #33062
- POST /api/settings/sidewalk-mode UpdateSidewalkModePreferences #33062
- POST /api/shopping/cart AddToCart #32525
- GET /api/shopping/preferences GetAlexaShoppingPreferences #32560
- POST /api/shopping/preferences UpdateAlexaShoppingPreferences #32560
- GET /api/skill/details/{applicationId}/{stage} RetrieveUnpublishedSkillDetailsPage #32557
- GET /api/skill/link/{vendorId}?state={state};access_token={accessToken};token_type={tokenType};expires_in={expiryTime};auth_code={authCode};code={code};base_redirect={pamsBaseRedirect};error={error};error_description={errorDescription};error_uri={errorUri} EstablishSkillAuthorization #32557
- GET /api/skills/enabled GetEnabledSkills #32557
- GET /api/skills/redirect-to-skill-authorization-uri?skillId={skillId};stage={stage} RedirectToSkillAuthorizationUri #32557
- POST /api/soprano/ GetRelationships #226866
- POST /api/soprano/ GetInvitationUrl #226871
- POST /api/soprano/ DissolveRelationships #226876
- DELETE /api/speakers/delete?speakerCID={speakerCID};speakerUUID={speakerUUID} DeleteHouseholdSpeaker #32545
- POST /api/speakers/enrollment/deleteVisualEnrollment DeleteVisualEnrollment #273311
- POST /api/speakers/enrollment/getFaceConsentStatus GetFaceConsentStatus #269298
- GET /api/speakers/enrollment/getVoiceEnrollmentEligibility?locale={locale};deviceType={deviceType};personId={personId};enrollmentContext={enrollmentContext}; GetVoiceEnrollmentEligibility #219831
- GET /api/speakers/enrollment/getVoiceEnrollmentEligibility?locale={locale};personECID={personECID};deviceType={deviceType};enrollmentContext={enrollmentContext}; GetVoiceEnrollmentEligibility #269291
- POST /api/speakers/enrollment/kids/createChildProfile?name={name};birthday={birthday};marketplaceId={marketplaceId};locale={locale} CreateKidProfile #269066
- GET /api/speakers/enrollment/kids/getAllChildProfiles?marketplaceId={marketplaceId};locale={locale}; GetAllChildProfiles #269066
- GET /api/speakers/enrollment/kids/getEligibilityForKidsEnrollment?marketplaceId={marketplaceId};locale={locale}; GetEligibilityForKidsEnrollment #220350
- GET /api/speakers/enrollment/kids/getOrCreateAlexaProfileForChild?childCustomerId={childCustomerId};marketplaceId={marketplaceId};locale={locale}; GetOrCreateAlexaProfileForChild #269066
- GET /api/speakers/enrollment/kids/getVpcStatus?customerId={childCustomerId};marketplaceId={marketplaceId} GetVpcStatus #269066
- PUT /api/speakers/enrollment/kids/updateChildProfile?childData={childData};marketplaceId={marketplaceId};locale={locale} UpdateKidProfile #269066
- PUT /api/speakers/enrollment/kids/updateChildProfile?grantConsentPurpose={grantConsentPurpose};marketplaceId={marketplaceId};locale={locale} GrantVoiceConsent #272988
- POST /api/speakers/enrollment/startVisualEnrollment StartVisualEnrollment #273375
- POST /api/speakers/enrollment/startVoiceEnrollment StartVoiceEnrollment #273223
- POST /api/speakers/enrollment/transferVisualEnrollment transferVisualEnrollment #273339
- GET /api/speakers/id/{speakerId} GetSpeakerById #32545
- DELETE /api/speakers/id?speakerCID={speakerCID};speakerUUID={speakerUUID} DeleteKidVoiceProfile #272988
- GET /api/speakers/implicit GetImplicitSpeakers #32545
- POST /api/speakers/music-linking LinkAmazonMusicCID #32545
- POST /api/speakers/music-linking-atoken LinkAmazonMusicAToken #32545
- GET /api/speakers/v2/{personId} GetSpeakerByIdV2 #32545
- GET /api/sports-update/search-teams?q={searchString} SportsSearchTeams #32559
- GET /api/sports-update/teams GetSportsUpdateTeamPreferences #32559
- POST /api/sports-update/teams FollowTeams #32559
- POST /api/sports-update/teams/unfollow UnfollowTeams #32559
- DELETE /api/sports-update/teams/{alexaId} UnfollowTeam #32559
- PUT /api/sports-update/teams/{alexaId} FollowTeam #32559
- POST /api/store/play-samples PlaySamplesFromStore #32624
- GET /api/tachyon/{deviceType}/{deviceId}/alphad GetDropInSettings #32583
- PUT /api/tachyon/{deviceType}/{deviceId}/alphad SetDropInSettings #32583
- GET /api/tachyon/{deviceType}/{deviceId}/alphada GetDropInAvailabilitySettings #32583
- PUT /api/tachyon/{deviceType}/{deviceId}/alphada SetDropInAvailabilitySettings #32583
- GET /api/telephony/c2ccontextid?serializedData={serializedData} GetClick2CallContextId #32572
- GET /api/telephony/click2callParams GetClick2CallParams #32572
- GET /api/things-to-try/notifications/preferences GetThingsToTryNotificationPreferences #225835
- GET /api/things-to-try/notifications/preferences GetShoppingNotificationPreferences #234277
- POST /api/things-to-try/notifications/preferences UpdateShoppingNotificationPreferences #234277
- GET /api/things-to-try?id={id};platform={platform};version={version} GetThingsToTryContentVariant #32604
- GET /api/third-party GetThirdPartyServices #32540
- PUT /api/third-party/{serviceName} UpdateThirdPartyAssociation #32540
- GET /api/third-party?mediaOwnerCustomerId={mediaOwnerCustomerId} GetThirdPartyServices #32540
- POST /api/todos CreateToDoEntry #32541
- GET /api/todos/{toDoItemId} FetchToDoById #32541
- PUT /api/todos/{toDoItemId} UpdateToDoEntry #32541
- GET /api/todos?startTime={startTime};endTime={endTime};size={size};type={type};completed={completed};offset={offset} FetchTodos #32541
- GET /api/traffic/commute/{id}/fastest_route_image?width={width};height={height} GetFastestRouteImage #32565
- GET /api/traffic/commute/{id}/route_details GetRouteDetailsUrl #32565
- GET /api/traffic/settings GetCustomerTrafficSettings #32565
- POST /api/traffic/settings UpdateCustomerTrafficSettings #32565
- GET /api/traffic/suggest?q={query};suggestionType={suggestionType};maxResults={maxResults} GetAutocompleteSuggestions #32565
- GET /api/traffic/transit/transit_lines_info?transportMode={transportMode};originLocation={originLocation};destinationLocation={destinationLocation};country={country} GetTransitLineInfo #32565
- GET /api/tunein/browse?url={url};contentType={contentType};mediaOwnerCustomerId={mediaOwnerCustomerId};deviceType={deviceType};deviceSerialNumber={deviceSerialNumber};deviceAccountId={deviceAccountId} TuneInBrowse #32629
- POST /api/tunein/queue-and-play?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};guideId={guideId};contentType={contentType};callSign={callSign};mediaOwnerCustomerId={mediaOwnerCustomerId} TuneInQueueAndPlay #32629
- GET /api/tunein/search?query={query};mediaOwnerCustomerId={mediaOwnerCustomerId} TuneInSearch #32629
- GET /api/tvlistings/settings GetTvListingsSettings #32606
- POST /api/tvlistings/settings UpdateTvListingsSettings #32606
- POST /api/unassign-device-from-child/{deviceSerialNumber}/{deviceType} UnassignDeviceFromChild #32630
- GET /api/users/me/features?version={version};platform={platform} GetVoxCustomerFeatures #32614
- GET /api/users/me?version={version};platform={platform} GetVoxCustomer #32614
- GET /api/utterance/audio/data?id={id}&base64={base64}&flv={flv} GetUtteranceAudio #32607
- GET /api/v1/appliances/{chrEntityId}/settings/{key} GetApplianceSetting #33084
- GET /api/v1/appliances/{chrEntityId}/settings/{key} GetApplianceSettingWithoutDomain #96718
- PUT /api/v1/appliances/{chrEntityId}/settings/{key} SetApplianceSettingWithoutDomain #33084
- GET /api/v1/appliances/{chrEntityId}/settings/{key}?domain={domain} GetApplianceSetting #33084
- GET /api/v1/appliances/{chrEntityId}/settings/{key}?domain={domain} GetApplianceSettingWithDomain #96718
- PUT /api/v1/appliances/{chrEntityId}/settings/{key}?domain={domain} SetApplianceSetting #33084
- PUT /api/v1/appliances/{chrEntityId}/settings/{key}?domain={domain} SetApplianceSettingWithDomain #96718
- GET /api/v1/devices/{deviceAccountId}/availableLocales GetAvailableLocales #33015
- GET /api/v1/devices/{deviceAccountId}/availableVoices GetAvailableVoices #33057
- GET /api/v1/devices/{deviceAccountId}/availableWakeWords GetDeviceWakeWords #33059
- GET /api/v1/devices/{deviceAccountId}/settings/{key} GetDeviceSetting #33085
- PUT /api/v1/devices/{deviceAccountId}/settings/{key} SetDeviceSetting #33085
- GET /api/v1/devices/{deviceAccountId}/settings?keys={keys} GetDeviceSettings #33085
- GET /api/v1/extensions/device/{deviceAccountId}/deviceSerialNumber/{deviceSerialNumber}/deviceType/{deviceType}/settingVisibilityState/{setting} GetSettingVisibilityState #33056
- GET /api/v1/extensions/providerDevice/{deviceAccountId}/deviceSerialNumber/{deviceSerialNumber}/deviceType/{deviceType}/capability/{capability} GetDependentDevices #33056
- POST /api/v1/multi-devices-syncing SetMultiDevicesSetting #33065
- GET /api/v2/music/settings/accountStatus/skills/{skillId} GetAccountStatus #42121
- GET /api/v2/music/settings/curated/available/profiles/{personId} GetCuratedProviderPreferencesV2 #219929
- GET /api/v2/music/settings/curated/profiles/{personId} RetrieveCuratedMusicProvidersV2 #42121
- GET /api/v2/music/settings/defaultAccounts GetDefaultAccounts #219929
- POST /api/v2/music/settings/defaultAccounts UpdateDefaultAccounts #90962
- GET /api/v2/music/settings/enabled/profiles/{personId} RetrieveEnabledMusicProvidersV2 #90962
- GET /api/v2/music/settings/providerPreferences/profiles/{personId} GetProviderPreferencesV2 #90962
- POST /api/v2/music/settings/providerPreferences/profiles/{personId} UpdateProviderPreferencesV2 #90962
- GET /api/video-devices/blast GetVideoDevices #32609
- GET /api/video-skills/videoApps GetVideoApps #32608
- GET /api/video-skills/videoSkills GetVideoSkills #32610
- GET /api/video/{deviceType}/{requestedDeviceLocale} GetVideoUrlV2 #32611
- GET /api/video/{videoFile}?requestedDeviceLocale={requestedDeviceLocale} GetVideoUrl #32611
- POST /api/voice-kick SetVoiceKickSettings #32612
- GET /api/voice-kick?clientDSN={serialNumber};clientDeviceType={deviceType} GetVoiceKickSettings #32612
- GET /api/voice-responses GetVoiceResponsesPreference #32613
- POST /api/voice-responses UpdateVoiceResponsesPreference #32613
- GET /api/wake-word GetWakeWords #32551
- POST /api/wake-word/disable-oobe-tutorial-mode DisableOOBETutorialMode #32551
- POST /api/wake-word/enable-oobe-tutorial-mode EnableOOBETutorialMode #32551
- PUT /api/wake-word/{deviceSerialNumber} SetWakeWord #32551
- GET /api/wake-words-downloaded?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};softwareVersion={softwareVersion} GetDownloadedWakeWords #32551
- GET /api/wake-words-locale?deviceSerialNumber={deviceSerialNumber};deviceType={deviceType};softwareVersion={softwareVersion} GetAvailableLocaleWakeWords #32551
- GET /api/wake-words?deviceType={deviceType};softwareVersion={softwareVersion} GetAvailableWakeWords #32551
- GET /api/wholeHomeAudio/lcr/v1/{deviceType}/{deviceSerialNumber}/{component}/inputAssociations GetInputAssociation #33054
- PUT /api/wholeHomeAudio/lcr/v1/{deviceType}/{deviceSerialNumber}/{component}/settings UpdateComponentSettings #33054
- GET /api/wholeHomeAudio/lcr/v1/{deviceType}/{deviceSerialNumber}/{component}/sinks GetAllSinksForSource #33054
- POST /api/wholeHomeAudio/lcr/v1/{deviceType}/{deviceSerialNumber}/{component}/sinks CreateStaticAssociation #33054
- GET /api/wifi/configs GetWifiCredentials #32616
- POST /api/wifi/configs/{deviceType}/{deviceSerialNumber} SaveWifiCredential #32616
- PUT /api/writeToCalendar/{id} UpdateCustomerWriteToCalendar #32527
- POST /api/writeToCalendar?id={calendarId} UpdateWriteToCalendarPreference #32527
- GET /api/zeitgeist/preferences/hard-news GetHardNewsPreference #32592
- POST /api/zeitgeist/preferences/hard-news UpdateHardNewsPreference #32592
- GET /external-auth/link?provider={providerName};service={serviceName};code={authCode};state={state};error={error} LinkAccount #32595
- GET /partner-authorization/establish?state={state};code={code};error={error};error_description={error_description};error_uri={error_uri} EstablishOAuth2Authorization #32556
- GET /v1/alexa-address/persons/personId/addresses GetCustomerAddresses #227682
- GET /v2/devices/{deviceAccountId}/settings/address SetAlexaDeviceAddress #237325
- GET api/allowed-providers GetAllowedProviders #32562
- GET api/authentication/redirect?returnToFragment={returnToFragment};warmSeat={warmSeat} GetAuthPortalUrl #32563
- GET api/authentication/validate-cookie?maxAgeInSeconds={maxAgeInSeconds} ValidateCookie #32563
- GET api/featureaccess-v2?f={featurelist} GetFeatureAccessStatesV2 #32588
- POST api/featureaccess-v3 GetFeatureAccessStatesV3 #32588
- GET api/language GetClientStrings #32573
- GET api/mp/A4BPresenceScanStatus GetA4BPresenceScanStatus #33083
- POST api/mp/SetAutoLockToggle SetAutoLockToggle #33083
- GET api/mp/SupportedFeatures?DeviceTypeId={DeviceTypeId};SoftwareVersionId={SoftwareVersionId};DeviceAccountId={DeviceAccountId} GetDeviceSupportedFeatures #33083
- GET api/mp/enrolledUserStatus GetEnrollmentGroupsForUser #33083
- GET api/mp/lockStatus?DeviceAccountId={DeviceAccountId} GetLockStatus #33083
- POST api/mp/setManualLockStatus SetManualLockStatus #33083
- GET api/strings GetStrings #32588
- GET getCustomerId GetCustomerId #32578
