# Alexa app backend API spec, derived from the Android Alexa app (static analysis)

Derived 2026-12-01 from the static contents of the Android Amazon Alexa app (`com.amazon.dee.app`, version name 2.2.734327.0, version code 967032705, React Native 0.81.5 bundle, bundle version 4.0.750995.0 per `assets/bundle_metadata.json`). Nothing was run and no Amazon host was contacted. The goal is an interoperability spec for alexactl, not a reverse-engineered app. Every claim is labelled **CONFIRMED** (a string or code seen, with evidence path) or **INFERRED** (deduction). Unknowns are listed in section 11.

After plan Phase 2 the machine readable source of truth is `lib/alexa-client/spec`; this document is research input.

## 1. Summary

The app is a React Native shell (Hermes bytecode v96) over a large Java and Kotlin host. The native Java layer holds the hosts, user agent builders, the CSRF cookie and header rule and the Amazon device registration code (the "MAP" identity library). The React Native bundle holds almost all product REST paths and every GraphQL document, because the GraphQL query text ships as plain strings in the bytecode string table. That makes the GraphQL surface fully recoverable (509 document strings, 412 operations, 97 fragments), while the REST surface is recoverable as paths only (1003 path strings, 893 distinct base paths) with no HTTP method, body or response shape, because those live in compiled bytecode logic.

Headline findings for alexactl:

- The group GraphQL documents that alexactl copied second hand are present in the app almost verbatim, including the input type names (`CreateDeviceGroupInput`, `UpdateDeviceGroupInput`, `DeleteDeviceGroupInput`), the `memberDeviceIds`, `memberDeviceIdsUpdateOperation` (`ADD`, `REMOVE`, `REPLACE`), `childDeviceGroupIds`, `homeIds` fields and the `forgetEndpoint` mutation. This is first-hand confirmation of alexactl's group and forget writes (section 6, 9).
- The app has a separate, richer `deregisterEndpoint` mutation and a `setEndpointEnablement` mutation that alexactl does not use yet.
- Device state and control have a full GraphQL path (`endpoint(id:)` with `features` fragments, `setEndpointFeatures` mutation with `featureControlRequests`). This is the replacement for the 403 prone `/api/phoenix/state` that `alexa-api-fixes.md` could not specify. Query and mutation text is in sections 6.4 and 6.5.
- The app labels its own platform identity differently from alexa-cookie2's iOS constants: Android user agent format, device type `A2TF17PFR55MTB`, and MAP user agent `AmazonWebView/MAPClientLib/...` (section 4). Constants that alexactl inherits from alexa-cookie2 (`A2IVLV5VM2W81`) are iOS app values and are not in the Android app's registration code.
- The names `getSmarthomeDevicesV2`, `getFireTVEntities`, `getEndpointFeatures` and `UpdateDeviceGroups` do not occur anywhere in the app (0 hits in bundle strings and in dex strings). They are alexa-remote2 or community method names, not Amazon identifiers. GraphQL operation names are client chosen labels, so this is not a contradiction of anything.

## 2. Scope, inputs and provenance

| Item | Value |
|---|---|
| Main APK | `xapk/com.amazon.dee.app.apk`, sha256 `9c565b05909226817bd68a5a3310315c3345967d260b9caee8fbaee3444a320f` |
| Native split | `xapk/config.armeabi_v7a.apk`, sha256 `86eb989530567a213ae68249af64325bff69e384e382c028ce11804bf4675818` |
| Source | APKPure xapk, **provenance unverified**: the APK signing certificate was not checked against Amazon's. Treat all findings as "what this binary says", not as an authenticated Amazon artifact. |
| Hermes bundle | `assets/index.bundle.hbc` (123712180 bytes, Hermes bytecode version 96, 329171 functions, 579030 strings) and `assets/smartfragments.bundle.hbc` (3784600 bytes, 18414 strings). |
| Tooling | jadx 1.5.7 (`--no-res`, 87108 Java files into `rev/out/jadx/sources`), a 70 line Python parser of the Hermes string table (`rev/out/hbcstrings.py`, header layout verified by reading back real strings such as `$metrics`), `strings`, `grep`. No Hermes disassembler was available, so function bodies were not read. |
| Native libs | 49 `.so` files in `config.armeabi_v7a.apk` were searched for `/api/`, `/nexus/`, `graphql`, `alexa.amazon`, `/auth/register`: 0 hits. They carry no API surface of interest. |

Evidence path convention: `jadx:` means a file under `rev/out/jadx/sources/`. `hbc:` means a string in `rev/out/s/index.hbcstr` (the extracted Hermes string table of `assets/index.bundle.hbc`, one string per line). `sm:` is the same for `smartfragments.bundle.hbc`. Local scratch outputs are in `rev/out/s/` (gitignored): `rest_all.txt` (1003 paths), `gqldocs.json` (509 documents), `ops_summary.json` (operation index).

Method limits that matter: Hermes string tables are deduplicated and ordered by an internal hash, not by use, so neighbouring strings give no context. A string proves the app contains a path or document. It does not prove the method, the live availability or that the account type of the owner can call it.

## 3. Hosts and regions

CONFIRMED sources: `jadx:com/amazon/dee/app/BuildConfig.java` lines 7 to 140, `jadx:com/amazon/alexa/assistant/foundation/model/Endpoint.java` (`getWebAPIHost`), `jadx:com/amazon/alexa/assistant/entitlement/DefaultAlexaEntitlementProvider.java` line 140, `jadx:com/amazon/alexa/app/notification/branch/BranchIntegrationService.java` line 32, `jadx:com/amazon/dee/app/services/environment/DefaultEnvironmentService.java`.

Web API ("Pitangui") hosts, one per marketplace, as in `HOST_BY_MARKETPLACE` and `ALLOWED_ALEXA_HOSTS`:

| Marketplace | Host |
|---|---|
| US | `alexa.amazon.com` |
| GB, IE (shares GB, INFERRED) | `alexa.amazon.co.uk` |
| DE | `alexa.amazon.de` |
| FR | `alexa.amazon.fr` |
| IT | `alexa.amazon.it` |
| ES | `alexa.amazon.es` |
| NL | `alexa.amazon.nl` |
| IN | `alexa.amazon.in` |
| JP | `alexa.amazon.co.jp` |
| CA | `alexa.amazon.ca` |
| AU | `alexa.amazon.com.au` |
| BR | `alexa.amazon.com.br` |
| MX | `alexa.amazon.com.mx` |
| CN, ID, RU | `alexa.amazon.cn`, `alexa.amazon.id`, `alexa.amazon.ru` (BuildConfig only, not in the allowed host set) |

Other host families seen in `BuildConfig`: auth hosts `www.amazon.<tld>` (`AUTH_HOST_*`), retail hosts `amazon.<tld>`, API gateway hosts `api.amazonalexa.com` (NA and BR, CA, MX), `api.eu.amazonalexa.com` (DE, ES, FR, IN, IT, NL, UK) and `api.fe.amazonalexa.com` (AU, ID, JP, RU) (`API_GATEWAY_HOST_*`), and "bob dispatch" hosts `na-bob-dispatch-prod-alexa.amazon.<tld>`, `eu-bob-dispatch-prod-alexa.amazon.<tld>`, `fe-bob-dispatch-prod-alexa.amazon.<tld>` (`BOB_HOST_*`).

Region naming: `Endpoint.java` maps the Prod region enum to `alexa.amazon.com` (region index 1, NA) and `layla.amazon.co.uk` (region index 2, EU) for `getWebAPIHost`, while `PreProd` maps to `pitangui.amazon.com`, `Gamma` to `polaron.amazon.com`, Alpha and Beta to `projectdee-ui.integ.amazon.com`. `pitangui.amazon.com`, `guiana.amazon.com`, `echo.amazon.com` and `alexa.amazon.com` are also listed in `ADDITIONAL_VALID_APP_URLS` (`DefaultEnvironmentService.java` line 187). The bundle also contains `layla.amazon.co.uk`, `layla.amazon.com`, `layla.amazon.de` (hbc strings). Cosmo hosts: `api.prod-iad.cosmo.alexa.amazon.dev` (NA) and `api.prod-zaz.cosmo.alexa.amazon.dev` (EU) (`Endpoint.java` lines 39, 42).

Interpretation (INFERRED): in this build `pitangui` is the pre-production web API host, `alexa.amazon.<tld>` is the production host for every marketplace, and `layla` is a regional EU host used by the Endpoint abstraction. alexa-remote2's use of `pitangui.amazon.com` and `layla.amazon.com` as production hosts is therefore historical or alias behaviour that this app no longer treats as the prod default. For an Ireland account, `alexa.amazon.co.uk` is the host this build would use if Ireland resolves to the GB marketplace; no Ireland specific host string exists in the app (UNKNOWN whether `en-IE` maps to GB).

Hosts counted: 16 distinct `alexa.amazon.<tld>` web API hosts (13 in the allowed set plus CN, ID, RU in BuildConfig, see table), 3 gateway hosts, 3 bob regions, 2 cosmo hosts, 4 non-prod name families. Total distinct web API hosts in the table: 16.

## 4. Registration, auth and request identity

### 4.1 Device registration (native MAP library)

CONFIRMED in `jadx:com/amazon/identity/kcpsdk/auth/c.java` (class `RegisterDeviceRequest`, builds the request) and `jadx:com/amazon/identity/auth/device/utils/AccountConstants.java` line 33:

- Method and path: the request is built with path `/auth/register` (c.java line 274). The host is the "panda" host of the identity environment (`EnvironmentUtils.getPandaPort()`, `getPandaDomainHeader()`). The cookie exchange URL is `https://<panda host>:<panda port>/ap/exchangetoken/cookies` (`jadx:com/amazon/identity/auth/device/bf.java` line 244). The path `/ap/exchangetoken` also exists (`jadx:com/amazon/identity/auth/device/fg.java` line 85).
- Headers set by the register request: `Content-Type: application/json`, `x-amzn-identity-auth-domain` (panda domain header), `x-amzn-identity-secure-session-token` (when present), `Accept-Language` (when set) and `Authorization: Bearer <token>` (when a bearer is used).
- Body is JSON. Top level keys seen in `c.java`: `requested_token_type` family (`requested_token_types`), `registration_data`, `auth_data`, `user_context_map`, `cookies`, `requested_extensions` is not present. Registration data keys: `domain` (constant `DeviceLegacy`, c.java lines 497 and 642), `device_type`, `device_serial`, `app_name`, `app_version`, `device_model`, `os_version` (set to `Build.FINGERPRINT`), `software_version`. Auth data variants: `use_global_authentication` (string "true"/"false"), `code` (authorization code), `code_pair`/`code_algorithm`/`private_code`/`public_code` (PKCE style), `user_id_password` (`user_id`, `password`), `sso_data` (`sso_code`, `register_directedId`, `host_device_type`, `host_device_serial`), `refresh_token`, `device_authentication_token`, `delegation_data`, `secondary_auth_data`, `mac_dms`, `device_secret`, `store_authentication_cookie`, `website_cookies`. Other top level keys: `device_info`, `device_metadata`, `device_name`, `device_type_id`, `account_pool`, `customer_info`, `primary_account_info`, `country_of_residence`, `register_as_primary`, `registration_mode`, `app_info`, `client_context`, `client_id`, `token_app_id`, `anonymous_data`, `dha_info`, `frc`, `shuma_account`, `preload_device_info`, `response_type`, `max_age`, `atmain`.
- The default placeholders when unset are `defaultAppName`, `defaultAppVersion` and `defaultSoftwareVersion` (c.java lines 504 to 520). `app_name` is normally the package name (`jadx:com/amazon/identity/auth/device/af.java` line 70, `rp.java` line 19, `getPackageName()`), so for this app `app_name` would be `com.amazon.dee.app` (INFERRED from the call, the value is read at run time).
- Device type of this app: `A2TF17PFR55MTB` (`jadx:com/amazon/alexa/configservice/metadata/MetadataProvider.java` line 70 and `jadx:com/amazon/alexa/mobilytics/internal/MinervaMetricsFactoryProvider.java` line 25, used as the metrics device type). INFERRED that this is also the device type passed to `/auth/register` for the Android app, since MAP takes it from the same app configuration; the register call site itself takes `device_type` at run time and was not traced.
- alexa-cookie2's `A2IVLV5VM2W81` appears once in the bundle (hbc, among other device type id strings), not in any registration code. It is the iOS app identity. CONFIRMED: not used in the Android native register path. UNKNOWN whether Amazon accepts either for customer owned clients.
- `client_domain: DeviceLegacy` (alexa-cookie2) is CONFIRMED as `AccountConstants.CLIENT_DOMAIN_DEVICE_LEGACY`.

### 4.2 User agents

- MAP library user agent: `AmazonWebView/MAPClientLib/<MAP version>/Android/<Build.VERSION.RELEASE>/<Build.MODEL>` (`jadx:com/amazon/identity/auth/device/wm.java` line 22). CONFIRMED.
- App bridge user agent for native HTTP: `PitanguiBridge/<versionName>-[PLATFORM=Android][MANUFACTURER=<m>][RELEASE=<r>][BRAND=<b>][SDK=<n>][MODEL=<m>]` (`jadx:com/amazon/dee/app/services/useragent/UserAgent.java` lines 41 to 70). CONFIRMED. The WebView variant appends ` PitanguiBridge/2.2.734327.0-[MANUFACTURER=..][RELEASE=..][BRAND=..][SDK=..][MODEL=..]` to the stock WebView user agent, without `PLATFORM` (`jadx:com/amazon/dee/app/ui/web/AlexaWebView.java` line 135). CONFIRMED.
- Compare: alexa-remote2's `AppleWebKit PitanguiBridge/2.2.595606.0-[HARDWARE=iPhone14_7][SOFTWARE=17.4.1][DEVICE=iPhone]` is the iOS format. The Android format uses different bracket keys. The bundle also parses `PitanguiBridge/(\d+).(\d+).(\d+).(\d+)-` and has a string `PitanguiBridge 2.0+` (hbc), so the server side or app side version gates features on this token. INFERRED.

### 4.3 CSRF and cookies for REST calls

CONFIRMED in `jadx:com/amazon/dee/app/util/CookieUtils.java`: REST calls to the web API host carry a `Cookie` header and a header named `csrf` whose value equals the `csrf` cookie value. If the cookie string has no `csrf=` entry, the app generates a random integer (`SecureRandom.nextInt()`), appends `csrf=<n>;` to the cookie and sends the same value in the `csrf` header. So the CSRF rule is a double submit check with a client chosen value, not a server issued token. The same `csrf` header name is used in `DefaultFeedbackClient.java` line 90 and `HttpRequestConstants.java` line 14. The bundle also contains `/api/v1/csrf` and `/csrf-token` paths, used by web flows (shopping lists, household operations); their relationship to the double submit rule is UNKNOWN.

Request id header: `x-amzn-RequestId` is set by native clients (`CamServiceClient.java` line 245, `DefaultCAMClient.java` line 133, `TraceInterceptor.java`), and also appears in the bundle. The value format was not read. Other custom headers present as strings (use unknown): `x-amzn-alexa-app`, `x-amzn-client`, `x-amzn-marketplace-id`, `x-amzn-sessionid`, `x-amzn-user-timezone`, `x-amzn-os-name`, `x-amzn-os-version`, `x-amzn-screen`, `x-amzn-scale`, `x-amzn-screen-orientation`, `x-amzn-media-capability`, `x-amzn-channel-id`, `X-Amzn-ClientId`, `X-Amzn-OperatorId`, `x-amz-access-token`.

`Routines-Version`: the header name is present in the bundle (hbc). alexactl sends `3.0.264101`; that exact string does not occur in this build. Version like strings found in the bundle: `3.0.1`, `3.0.161529`, `3.0.286155`, `3.0.294761`. Which, if any, is the routines header value is UNKNOWN (the value is a literal inside function bytecode, not attributable from the string table). INFERRED that the current value is newer than alexactl's. Superseded by `alexa-app-rest-callsites.md` sections 4.3 and 6: the app constant is `3.0.286155` (CONFIRMED-static); server enforcement is still UNKNOWN.

### 4.4 Auth to REST and GraphQL

Cookie based web API session plus `csrf` (4.3). Bearer tokens (`Authorization: Bearer`) are used by MAP and by several service clients. `x-amz-access-token` strings exist. Which of the 893 REST paths use cookie and which use token auth is UNKNOWN. The native PKCE style fields (`code_pair`, `code_algorithm`) exist, matching alexa-cookie2's PKCE `/auth/register` flow. Exact PKCE method (S256) is not visible in the register builder (algorithm value assigned elsewhere), UNKNOWN.

## 5. REST surface

1003 path strings, 893 distinct base paths (query string removed), extracted from the Hermes string table of `assets/index.bundle.hbc` by a path shaped string filter. Full list in Appendix A. Method, request body and response shape are NOT recoverable statically (compiled bytecode). Path templates use `{name}` placeholders and join query parameters with `;` (for example `/api/activities?startTime={startTime};endTime={endTime};size={size};offset={offset}`); INFERRED that the `;` is a template library separator that is expanded to `&` on the wire.

Group counts by path prefix (distinct base paths): `/api/v1` 42, `/api/smarthome` 37, `/api/speakers` 24, `/app/secure` 22, `/api/iheartradio` 21, `/api/communications` 20, `/api/lemur` 20, `/api/behaviors` 17, `/api/vsk` 16, `/api/enrollment` 15, `/api/phoenix` 15, `/api/settings` 15, `/api/media` 13, `/api/wholeHomeAudio` 13, `/api/bluetooth` 12, `/api/gordonservice` 12, `/api/smarthome-cameras` 12, `/api/cloudplayer` 11, `/api/discover` 11, `/api/shNetworking` 11, then smaller groups.

Groups relevant to alexactl (CONFIRMED strings, method UNKNOWN):

| Area | Paths |
|---|---|
| Devices | `/api/devices-v2/device`, `/api/devices-v2/device?cached=true`, `?cached=false`, `/api/devices-v2/devices`, `/api/devices-v2/getdevicesv2`, `/api/devices-v2/{deviceTypeGroup}`, `/api/devices-v2/{deviceTypeGroup}/{deviceSerialNumber}`, `/api/devices`, `/api/devices/device`, `/api/devices/device/{serialNumber}?deviceType={deviceType}`, `/api/devices/{deviceTypeGroup}/{serialNumber}`, `/api/devices/app`, `/api/device-preferences` (+ `?cached={cached}`, `/{id}`, `/set-default`), `/api/device-locale/{deviceSerialNumber}/{deviceType}`, `/api/device-time-zone/{deviceId}/{deviceType}`, `/api/device-wifi-details`, `/api/device/settings/`, `/api/device/op-mode`, `/api/devices-settings/v1/efdDevices` |
| Smart home legacy (phoenix) | `/api/phoenix`, `/api/phoenix/`, `/api/phoenix/alias`, `/api/phoenix/alias/{aliasId}`, `/api/phoenix/appliance`, `/api/phoenix/appliance/{applianceId}`, `/api/phoenix/appliance/{applianceId}/enablement`, `/api/phoenix/appliance/{targetEntityId}/preference`, `/api/phoenix/appliances/type`, `/api/phoenix/discovery`, `/api/phoenix/group/`, `/api/phoenix/group/{groupId}`, `/api/phoenix/reset`, `/api/phoenix/state`, `/api/phoenix/v2/appliance`, `/api/phoenix/v2/appliance/{applianceId}/enablement` |
| Smart home new | `/api/smarthome/v2/endpoints`, `/api/smarthome/v1/appliances`, `/api/smarthome/v1/presentation/devices/control`, `/api/smarthome/v1/services/enrollment`, `/api/smarthome/discovery/v1/`, `/api/smarthome/discovery/v2/`, `/api/smarthome/discovery/v1/setupFlowTemplates/hydrate`, `/api/smarthome/notifications/v2/appliances`, plus security, energy, hunches, air quality groups (Appendix A) |
| Routines and behaviors | `/api/behaviors/automations` (+ `/`, `/{automationId}`, `/{behaviorId}`, `?limit={limit};nextToken={nextToken}`), `/api/behaviors/v2/automations`, `/api/behaviors/v2/skills`, `/api/behaviors/preview`, `/api/behaviors/executeRoutine`, `/api/behaviors/operation/validate`, `/api/behaviors/devices`, `/api/behaviors/skills`, `/api/behaviors/blacklist`, `/api/behaviors/featured`, `/api/behaviors/actionDefinitions?skillId=`, `/api/behaviors/entities?skillId=`, `/api/behaviors/triggers?skillId=`, `/api/behaviors/eligibility/`, `/api/routines`, `/api/routines/routine/`, `/api/routines/routine/recommended`, `/api/routines/routinesandgroups`, `/api/routines/group`, `/api/routines/recommended`, `/api/routines/batchQuerySuggestedRoutines` |
| Notifications, alarms, timers | `/api/notifications`, `/api/notifications/{notificationId}`, `/api/notification/sounds`, `/api/notification/default-sound`, `/api/notification/settings/alarms`, `/api/ascending-alarm`, `/v1/alerts/alarms`, `/v1/alerts/alarms/`, `/v1/alerts/timers`, `/v1/alerts/timers/` |
| Lists, to-dos | `/api/namedLists`, `/api/namedLists/{listId}`, `/api/namedLists/{listId}/item`, `/api/namedLists/{listId}/item/{itemId}`, `/api/namedLists/{listIds}/items?startTime=...`, `/api/todos`, `/api/todos/{toDoItemId}`, `/api/lists/*` (partner and preference helpers) |
| DND | `/api/dnd/status`, `/api/dnd/schedule`, `/api/dnd/device-status-list` |
| Media and now playing | `/api/np/player`, `/api/np/queue`, `/api/np/command`, `/api/np/list-media-sessions`, `/api/np/list-targets`, `/api/np/media-session`, `/api/np/cast-media-session`, `/api/np/control-media-session`, `/api/media/state`, `/api/media/queue`, `/api/media/historical-queue`, `/api/media/play-historical-queue`, `/api/media/thumbs-up`, `/api/media/thumbs-down`, `/api/media/provider-capabilities`, `/api/cloudplayer/*`, `/api/audible/*`, `/api/ebooks/queue-and-play` |
| Activity and cards | `/api/activities`, `/api/activities/{activityId}`, `/api/activities/thumbs-down/{activityId}`, `/api/cards`, `/api/cards/{cardId}`, `/api/activity-dialog-items` |
| Bluetooth | `/api/bluetooth/*` (12 paths: initiate-scan-for-sinks, pair-sink, unpair-sink, disconnect-sink, enable-pairing-mode, forget-all-pairings, ...) |
| Account, bootstrap, household | `/api/bootstrap`, `/api/customer-status`, `/api/customer-preferences`, `/api/users/me?version={version};platform={platform}`, `/api/users/me/features?...`, `/api/household`, `/api/household/removeUser`, `/api/household/CSRFToken?...`, `/api/profile/graphql`, `/api/person-auth/*` |
| Push registration | `/api/mobilepushnotifications/register`, `/unregister`, `/registerWithDMPS`, `/unregisterWithDMPS`, `/setpermission` |
| Skills | `/app/secure/enable-skill`, `/app/secure/disable-skill`, `/app/secure/link-account`, `/app/secure/your-skills-page`, `/api/skills/enabled`, `/api/skill/link/{vendorId}`, `/api/v1/skills/{skillId}/stages/{stage}/consent` |
| Multi room and whole home audio | `/api/lemur/*` (20), `/api/wholeHomeAudio/*` (13), `/api/biloba/v2/groups/~latest` |

Not found as a path string (CONFIRMED absent from the bundle string table): `/api/announcements`, `/api/behaviors/v2/automations/{id}` as a distinct template (only the base `/api/behaviors/v2/automations` and `/api/behaviors/automations/{automationId}` exist), `/api/send-message`, `/api/v1/messages/send` style paths for TTS or speak commands (speak and announce are likely sequence commands posted to `/api/behaviors/preview`, INFERRED from alexa-remote2 and the presence of that path, command catalog UNKNOWN). Text announcements live in the native Comms library, outside this bundle (UNKNOWN).

## 6. GraphQL surface: `POST /nexus/v1/graphql`

CONFIRMED: `/nexus/v1/graphql` and `nexus/v1/graphql` are bundle strings. The app uses Apollo Client with `apollo-link-batch-http` (string `apollo-link-batch-http does not support GET requests`), `PersistedQueryLink.persistedQueryHashes`, a persisted Apollo cache (`fuji-apollo-cache`, `apollo-cache-persist`) and `@graphql-codegen/client-preset`. Consequences (INFERRED): the request body may be a single object or a JSON array of operations (batching), operations may be sent as persisted query hashes with the query text omitted or as a fallback retry, and each document is generated with `operationName` equal to the document name. alexactl's plain `{query, variables}` object POST matches the non-batched, non-persisted form. A second, separate GraphQL endpoint for profiles exists: `/api/profile/graphql` (CONFIRMED string; documents `account { account { profiles ... } }` below).

Counts: 509 document strings = 412 operations (357 unique operation names: 235 queries, 122 mutations) + 97 fragments. Root fields: 46 distinct query roots, 62 distinct mutation roots. One `subscribe` field is present but no `subscription` document was matched (UNKNOWN transport for realtime). No unnamed `query {` documents were scanned for (the document filter required a name); alexa-remote2 style anonymous documents may exist.

Complete operation index with root fields: Appendix B. Short query text below is paraphrased to the minimal selection set needed; verbatim full documents are in `rev/out/s/gqldocs.json` (documents carry different variants under the same name).

### 6.1 Endpoints (device inventory)

Roots: `endpoints(endpointsQueryParams:)` (5 documents), `listEndpoints(listEndpointsInput:)` (68 variants), `endpoint(id:)` (54).

`query CustomerSmartHome` (CONFIRMED, matches alexa-remote2's inventory query that alexactl relies on):

```graphql
query CustomerSmartHome { endpoints(endpointsQueryParams: { paginationParams: { disablePagination: true } }) { items { endpointId id friendlyName associatedUnits { id } displayCategories { all { value } primary { value } } description { type value { text } } friendlyNameObject { value { text } } legacyIdentifiers { chrsIdentifier { entityId } dmsIdentifier { deviceType { type value { text } } deviceSerialNumber { type value { text } } } } isEnabled serialNumber { type value { text } } softwareVersion { type value { text } } legacyAppliance { applianceId applianceTypes endpointTypeId friendlyName friendlyDescription manufacturerName connectedVia modelName entityId actions mergedApplianceIds capabilities applianceNetworkState version isEnabled customerDefinedDeviceType customerPreference alexaDeviceIdentifierList aliases driverIdentity additionalApplianceDetails isConsentRequired applianceKey appliancePairs deduplicatedPairs entityPairs deduplicatedAliasesByEntityId relations } } } }
```

Observation (CONFIRMED): `legacyAppliance.applianceNetworkState` is selected with no sub-selection in the app, so it is a scalar (likely a JSON scalar), not an object type. alexactl's schema reads `applianceNetworkState.reachability` from a live response; that is compatible only if the scalar is delivered as a JSON object, which is what alexactl observed. The app itself does not use that field for online state. It reads the `Reachability` feature: `features { name instance properties { ... on Reachability { name type reachabilityStatusValue accuracy } } }` (CONFIRMED, fragments `AirQualityMonitorEndpoint`, `CategoryEndpoint`, `EndpointState`). `reachabilityStatusValue` is the app's online signal; its enum values are not in the strings (UNKNOWN, `REACHABLE` and `UNREACHABLE` expected, INFERRED).

`listEndpoints` variants (the app's modern list), minimal form:

```graphql
query listEndpoints { listEndpoints(listEndpointsInput: {}) { endpoints { id displayCategories { all { value } primary { value } } friendlyNameObject { value { text } } model { value { text } } enablement legacyIdentifiers { dmsIdentifier { deviceSerialNumber { value { text } } deviceType { value { text } } } chrsIdentifier { entityId } } alexaEnabledMetadata { isVisible category } serialNumber { value { text } } endpointReports { reporter { id namespace } } } } }
```

`ListEndpointsInput` fields seen (CONFIRMED): `endpointIds`, `includeHouseholdDevices`, `displayCategory`, `allDisplayCategories`, `enablement` (value `ENABLED`), `filterExpressions` (`filterKey` `serialNumber.value.text`, `filterValue`), `latencyTolerance` (`LatencyToleranceValue`, enum strings `LOW`, `MEDIUM`, `HIGH`, `LOWEST`, `HIGHEST` are in the bundle, which of them belong to it is INFERRED). Other fields seen on `Endpoint`: `dmsIdentifier { deviceType dsn }`, `deviceAccountId`, `endpointReports`, `relationships { sourceFor destinationFor }`, `parentComponent`, `childComponents`, `connections { type macAddress }`, `firstPartyMetadata { firmwareVersion manufacturerHelpUrl privacyPolicyUrl timeZone { ianaId region } }`, `isSpaceEligible`, `creationTime`.

Lookup by DSN, useful to join Echo devices to endpoints (CONFIRMED):

```graphql
query getEndpointsBySerialNumber($dsn: String!) { listEndpoints(listEndpointsInput: { filterExpressions: [{ filterKey: "serialNumber.value.text" filterValue: $dsn }], enablement: ENABLED, includeHouseholdDevices: true }) { endpoints { id legacyIdentifiers { dmsIdentifier { deviceSerialNumber { value { text } } deviceType { value { text } } } } } } }
```

### 6.2 Device groups

CONFIRMED against alexactl `graphqlMutations.ts` and `groups.ts`.

```graphql
query listDeviceGroups($input: ListDeviceGroupsInput!) { listDeviceGroups(listDeviceGroupsInput: $input) { deviceGroups { id friendlyName { value { text } } memberDevices { items { id endpointId friendlyNameObject { type value { text } } displayCategories { primary { value } } dmsIdentifier { deviceType dsn } } } childDeviceGroups { id } speakerConfiguration { playMusicTargetingType selectedSpeakers { type endpointId } } } paginationInfo { totalCount nextToken } completeResult } }
mutation createDeviceGroup($friendlyName: String!, $memberDeviceIds: [String!], $childDeviceGroupIds: [String!], $homeIds: [HomeId!]) { createDeviceGroup(createDeviceGroupInput: { friendlyName: $friendlyName memberDeviceIds: $memberDeviceIds childDeviceGroupIds: $childDeviceGroupIds homeIds: $homeIds }) { deviceGroup { id friendlyName { value { text } } memberDevices { items { id } } childDeviceGroups { id } } } }
mutation updateDeviceGroup($deviceGroupId: String!, $memberDeviceIds: [String!], $memberDeviceIdsUpdateOperation: CollectionOperationOptions!) { updateDeviceGroup(updateDeviceGroupInput: { deviceGroupId: $deviceGroupId memberDeviceIds: $memberDeviceIds memberDeviceIdsUpdateOperation: $memberDeviceIdsUpdateOperation }) { deviceGroup { id friendlyName { value { text } } memberDevices { items { id } } childDeviceGroups { id } } } }
mutation deleteDeviceGroup($deviceGroupId: String!) { deleteDeviceGroup(deleteDeviceGroupInput: { deviceGroupId: $deviceGroupId }) { deviceGroupId } }
```

Also present: `updateDeviceGroup` rename form (`friendlyName: String!`), `childDeviceGroupIds` with `childDeviceGroupIdsUpdateOperation: REPLACE`, `updateDeviceGroupSpeakerConfiguration` (`deviceGroupId`, `selectedSpeakers: [GroupEndpointSpeakerInput!]!`, `playMusicTargetingType`, value `ONLY_WHEN_GROUP_NAME_IS_SPOKEN`), `GroupEndpointSpeakerInput` fields `type`, `endpointId`, paginated `listDeviceGroups` (`groupsPaginationParams { disablePagination pageSize nextToken }`), and `listDeviceGroups(listDeviceGroupsInput: { deviceGroupIds: [..] })`. `CollectionOperationOptions` values seen as literals: `ADD`, `REMOVE`, `REPLACE`.

### 6.3 Forget, deregister, enablement, rename

```graphql
mutation forgetEndpoint($endpointId: EndpointId!, $allowDmsBackedEndpoint: Boolean) { forgetEndpoint(forgetEndpointInput: { endpointId: $endpointId, allowDmsBackedEndpoint: $allowDmsBackedEndpoint }) { endpointId } }
mutation deregisterEndpoint($endpointId: EndpointId!, $deregistrationReason: String) { deregisterEndpoint(deregisterEndpointInput: { endpointId: $endpointId, deregistrationReason: $deregistrationReason }) { endpointId error { code message } } }
mutation SettingsEndpointEnablement($input: SetEndpointEnablementInput!) { setEndpointEnablement(input: $input) { endpoint { id enablement } error { __typename ... on Error { message } } } }
mutation setEndpointFriendlyName($endpointId: EndpointId!, $friendlyName: String!) { setEndpointFriendlyName(input: { endpointId: $endpointId, friendlyName: $friendlyName }) { endpoint { id friendlyNameObject { value { text } } } } }
mutation SetEndpointPrimaryDisplayCategory($input: SetEndpointPrimaryDisplayCategoryInput!) { setEndpointPrimaryDisplayCategory(input: $input) { endpoint { id displayCategories { primary { value } all { value } } } } }
```

`forgetEndpoint` appears with and without `allowDmsBackedEndpoint` (two documents). The variable type for the id is the scalar `EndpointId!` (in alexactl the whole input is passed as `ForgetEndpointInput!`; both are valid GraphQL, the server schema accepts the object input `forgetEndpointInput`). `deregisterEndpoint` is a different, app owned removal path whose semantics versus `forgetEndpoint` are UNKNOWN (INFERRED: `deregister` is the first party device removal, `forget` the third party endpoint removal).

### 6.4 Device state reads

State is read through `endpoint(id: $endpointId)` with a `features(latencyToleranceValue: $latencyTolerance)` sub-selection and inline fragments by feature type. CONFIRMED (fragment `EndpointState` in query `DevicesChannelGetEndpointState`, abbreviated):

```graphql
query DevicesChannelGetEndpointState($endpointId: String!, $latencyTolerance: LatencyToleranceValue) { endpoint(id: $endpointId) { id enablement features(latencyToleranceValue: $latencyTolerance) { name instance properties { type name ... on TemperatureSensor { value { value scale } accuracy } ... on ThermostatMode { thermostatModeValue accuracy } ... on Setpoint { deviceNativeScaleValue value { value scale } accuracy } ... on Lock { lockState accuracy } ... on Power { powerStateValue accuracy } ... on Reachability { reachabilityStatusValue accuracy } } } friendlyNameObject { value { text } } legacyIdentifiers { dmsIdentifier { deviceType { value { text } } deviceSerialNumber { value { text } } } } displayCategories { all { value } primary { value } } endpointReports { reporter { id namespace } skillStatus { status skillName } } } }
```

Bulk state: `query listEndpointsFeatures($latencyTolerance: LatencyToleranceValue!) { listEndpoints(listEndpointsInput: { latencyTolerance: $latencyTolerance }) { endpoints { ...LeapFrogEndpointState } } }` and `SmartHomeDataClientGetAllEndpointsWithState` (alias `endpoints: listEndpoints(listEndpointsInput: {})`, `items: endpoints`). Feature property types seen as inline fragments (CONFIRMED, counts across 509 docs): `Reachability` 39, `Power` 21, `TemperatureSensor` 19, `ThermostatMode` 17, `Setpoint` 16, `Lock` 13, `RangeValue` 11, `DetectionState` 9, `Brightness` 8, `Snapshot` 6, `ArmState` 5, `Mode` 5, `ColorProperty`, `BrightnessProperty`, `ColorTemperatureProperty`, `ToggleState`, `Battery`, `Illuminance`, `Percentage`, `StatusCode` (with `StatusCodeSemantics`), and others (full list in `ops_summary` section of Appendix B). Value fields: `powerStateValue`, `brightnessStateValue`, `reachabilityStatusValue`, `thermostatModeValue`, `lockState`, `toggleStateValue`, `rangeValue { value }`, `armStateValue`, `detectionStateValue`, `value { value scale }` for temperatures. Enum member literals for these values are UNKNOWN (they come from the server schema, not from the documents).

Camera snapshot (CONFIRMED): `query getCameraSnapshot($id: String!) { endpoint(id: $id) { id features { name properties { ... on Snapshot { timeOfSample snapshotValue { authenticationType uri uriExpirationTime } } } } } }`.

### 6.5 Device control

The universal control mutation is `setEndpointFeatures` (32 documents use it). CONFIRMED:

```graphql
mutation SetEndpointFeatures($input: SetEndpointFeaturesInput!) { setEndpointFeatures(setEndpointFeaturesInput: $input) { featureControlResponses { endpointId featureName instance featureOperationName payload code } errors { endpointId featureName instance featureOperationName code message } } }
mutation setFeatureForEndpoint($endpointId: String, $featureName: FeatureName!, $featureOperationName: FeatureOperationName!) { setEndpointFeatures(setEndpointFeaturesInput: { featureControlRequests: [{ endpointId: $endpointId, featureName: $featureName, featureOperationName: $featureOperationName }] }) { featureControlResponses { endpointId } errors { endpointId code } } }
mutation setEndpointFeaturesV2($input: SetGenericEndpointFeaturesInput!) { setEndpointFeaturesV2(input: $input) { featureControlResponses { code endpointId featureName featureOperationName instance payload responsePayload { type ... on GenericFeatureResponse { genericResponse } } } errors { code message endpointId featureName featureOperationName } } }
```

Request shape of `SetEndpointFeaturesInput` (CONFIRMED): `{ featureControlRequests: [ { endpointId, featureName, featureOperationName, instance?, payload? } ] }`. Names seen as literals: `featureName` `power`, `lock`, `toggle`, `range`, `brightness`, `threadNetworkManager`; `featureOperationName` `setBrightness`, `setRangeValue`, `startCredentialSharing`, `getActiveOperationalDataset`. Operation name strings present in the bundle (may be `FeatureOperationName` enum members, INFERRED, not attributable): `turnOn`, `turnOff`, `lock`, `unlock`, `toggle`, `setToggleState`, `setRangeValue`, `adjustRangeValue`, `setBrightness`, `setThermostatMode`, `setTargetSetpoint`. The `payload` JSON shape per operation is UNKNOWN (built in bytecode). Domain wrappers also exist: `SmartHomeFdalFujiCommonsSetPower`, `...SetBrightness`, `...SetLock`, `...SetLockWithPin`, `...SetRange`, `...SetToggle`, `...SetThermostatFeature`, `...SetSecureHomeModeState`, `ArmSecurityPanel`, `climateControlSetEndpointFeatures`.

### 6.6 Homes, premises, favorites, scenes, automations, setup

- Homes and premises: `homes(input:{ids,nextToken})`, `createHome`, `deleteHome`, `updateHomeName`, `updateHomeAddress`, `moveEntitiesToHome`, `associateExternalLocationWithHome`, `premises`, `createPremises`, `deletePremises`, `updatePremises`. Home id type is `GroupId`/`HomeId`. Query: `query listHomes($homeIds: [GroupId!]!) { homes(input: { ids: $homeIds }) { items { id addressId name { value { text } } } } }`.
- Favorites: `favorites`, `possibleFavorites`, `addFavorite`, `removeFavorite`, `rearrangeFavorites`.
- Automations over GraphQL (new vs alexactl): `query { automations(input: { filter: { types: [ROUTINE] }, nextToken }) { items { id ... on Routine { tags } } nextToken } }`, `mutation batchCreateAutomations($input: BatchCreateAutomationsInput!) { batchCreateAutomations(input: $input) { results { automation { ... on ScriptedAutomation { id } } error { type message } } } }`, `batchUpdateAutomations`, `deleteAutomation($input: DeleteAutomationInput!) { deleteAutomation(input: $input) { automationId } }`, `activateAutomation($input: ActivateAutomationInput!)`. CONFIRMED that the app has these; whether they apply to the owner's classic routines or only to scenes and smart home automation types (`ScriptedAutomation`, `Routine`) is UNKNOWN. This bears on sfnis' claim that routine delete over GraphQL is FORBIDDEN (it cannot be evaluated from static analysis).
- Setup and discovery: `initializeSetupWorkflowSessionState*`, `transitionSetupWorkflowSessionState*`, `deleteSetupWorkflowSessionStateV3`, `setupWorkflowSessionState`, `availableSetupExperiences`, `eligibleExperiences`, `setupConfigurationRecommendation(V2)`, Matter and Thread operations (`Elements_Chip_Control_Matter*`, `getActiveOperationalDataset`).
- Misc: `getNotifications($input: GetNotificationsInput!)` returns `notifications { notificationId experienceKey deliveryChannel state content target { ids sessionDirective } }`; `getSmartHomeContents` (home feed recommendations); `account { account { customerId profiles { personId name { firstName } profileType alexaInfo { isAlexaEnrolled commsInfo { commsPersonId } } } } }` (served by `/api/profile/graphql`, INFERRED from the string pair).
- Lighting and climate: circadian lighting, away lighting, ramp preferences, home modes, thermostat schedules, air quality history, demand response (`GetDemandResponseSchedule`, `CancelDemandResponseSchedule`).

### 6.7 Error shape

Documents select `errors { endpointId code }`, `error { code message }`, `error { type message }`, `error { __typename ... on Error { message } }` as in-band mutation errors in addition to the top level GraphQL `errors` array. Features can also return `HomeManagementError`, `DependencyError`, `ValidationError`, `EndpointErrorResponse` types (inline fragments seen). CONFIRMED that mutations carry per item errors; so success of a multi item `setEndpointFeatures` must check `errors` as well as top level `errors` (INFERRED).

## 7. Compared with what alexactl already has

### CONFIRMED by the app (first-hand evidence)

- `POST /nexus/v1/graphql` path (hbc string) and the `{query, variables}` request form.
- `listDeviceGroups(listDeviceGroupsInput:)` document shape with `id`, `friendlyName { value { text } }`, `memberDevices { items { id } }`, `childDeviceGroups { id }` (matches `groups.ts` line 12).
- `createDeviceGroup`, `updateDeviceGroup`, `deleteDeviceGroup` mutation names, input type names `CreateDeviceGroupInput`, `UpdateDeviceGroupInput`, `DeleteDeviceGroupInput`, argument names `createDeviceGroupInput`, `updateDeviceGroupInput`, `deleteDeviceGroupInput`, fields `friendlyName`, `memberDeviceIds`, `memberDeviceIdsUpdateOperation` (`ADD`, `REMOVE`, `REPLACE`), `childDeviceGroupIds`, `homeIds`, and response `deviceGroup { id ... }` / `deviceGroupId`.
- `forgetEndpoint(forgetEndpointInput:)` with `endpointId`, response `{ endpointId }`, optional `allowDmsBackedEndpoint`.
- `endpoints(endpointsQueryParams: { paginationParams: { disablePagination: true } }) { items {...} }` with `legacyAppliance` fields `applianceId`, `applianceTypes`, `friendlyName`, `friendlyDescription`, `manufacturerName`, `modelName`, `connectedVia`, `applianceNetworkState`; and `manufacturer`/`model`/`serialNumber` as `{ value { text } }` objects; `legacyIdentifiers.dmsIdentifier` with `deviceType` and `deviceSerialNumber` as `{ value { text } }`; `enablement`; `displayCategories.primary.value`.
- REST paths used by alexactl: `/api/devices-v2/device` (+ `?cached=false`), `/api/devices/device/{serialNumber}`, `/api/behaviors/automations` and `/api/behaviors/v2/automations`, `/api/behaviors/operation/validate`, `/api/phoenix`, `/api/phoenix/appliance/{id}`, `/api/phoenix/group/{id}`, `/api/phoenix/state`, `/api/np/*`, `/api/routines/*`, `/api/dnd/*`, `/api/notifications`, `/api/namedLists`, `/api/media/state`. Path existence only; methods unknown.
- Registration constants: `/auth/register`, `/ap/exchangetoken/cookies`, `/ap/exchangetoken`, client domain `DeviceLegacy`, header `x-amzn-RequestId`, header `csrf` and cookie `csrf`, user agent token `PitanguiBridge`, marketplace hosts `alexa.amazon.co.uk` etc.

### NEW (not in alexactl)

- GraphQL state reads (`endpoint(id:)` plus `features` fragments, `listEndpointsFeatures`) and control (`setEndpointFeatures`, `setEndpointFeaturesV2`), section 6.4 and 6.5. This closes the gap listed in `alexa-api-fixes.md` ("exact GraphQL text for state reads and controls").
- `deregisterEndpoint`, `setEndpointEnablement`, `setEndpointFriendlyName`, `setEndpointPrimaryDisplayCategory`, `updateDeviceGroupSpeakerConfiguration`, `listEndpoints` with `filterExpressions` by DSN, `homes`/`premises` model, favorites, GraphQL automations (`automations`, `batchCreateAutomations`, `deleteAutomation`, `activateAutomation`), `getNotifications`, `/api/profile/graphql`.
- Android user agent format, MAP register request body keys, `x-amzn-identity-auth-domain` header, CSRF double submit rule with client chosen value, the Apollo batching and persisted query transport hints.
- REST groups with no alexactl coverage: `/api/smarthome/v2/endpoints`, `/v1/alerts/alarms`, `/v1/alerts/timers`, `/api/activities`, `/api/cards`, `/api/wholeHomeAudio/*`, `/api/lemur/*`, `/api/bluetooth/*` and the rest of Appendix A.
- `layla.amazon.<tld>` and `alexa.amazon.<tld>` as production hosts per `Endpoint.java`; `api.<region>.amazonalexa.com` gateways.

### CONTRADICTED or at odds with alexactl or its sources

- alexa-cookie2 constants are iOS: this Android build has device type `A2TF17PFR55MTB` and different user agent shapes (section 4). `A2IVLV5VM2W81` is not the Android registration identity. Not a contradiction of alexactl's behaviour, but alexactl must not call these "the Alexa app" constants for Android.
- Routines header: alexactl sends `Routines-Version: 3.0.264101`; this build does not contain that string. Candidate newer strings exist (section 4.3). INFERRED drift. Superseded by `alexa-app-rest-callsites.md` sections 4.3 and 6: the app constant is `3.0.286155` (CONFIRMED-static); server enforcement is still UNKNOWN.
- `pitangui.amazon.com` is labelled PreProd in this build (`Endpoint.java`), not the production NA host that alexa-remote2 uses. INFERRED that alexa-remote2's default host is legacy.
- alexactl `smartHomeEndpoints.ts` reads reachability from `legacyAppliance.applianceNetworkState.reachability`. The app does not use that field for online state, it reads the `Reachability` feature (`reachabilityStatusValue`). Not wrong if the live response contains the object, but fragile (INFERRED).
- alexactl `groups` doc comment says `associatedUnitIds` causes BAD_REQUEST on create. The app's create documents never send `associatedUnitIds` (only `associatedUnits { id }` in a selection), consistent with alexactl's choice. The BAD_REQUEST claim itself is not testable statically.
- sfnis report that routine deletion over GraphQL is FORBIDDEN: the app has a `deleteAutomation` mutation. The two are compatible only if `deleteAutomation` is limited to some automation types (UNKNOWN).
- The names in the task list `getSmarthomeDevicesV2`, `getFireTVEntities`, `getEndpointFeatures`, `UpdateDeviceGroups` are absent from the app, so they are library level names, not Amazon API identifiers. The closest Amazon side names are `CustomerSmartHome` or `listEndpoints` (inventory), `endpoint`/`DevicesChannelGetEndpointState` (state), `setEndpointFeatures` (control), `updateDeviceGroup` (group edit). Fire TV entities are probably ordinary endpoints; 128 hbc strings mention `FireTV` but no GraphQL document uses a dedicated Fire TV root (INFERRED).

## 8. Recommended wire changes for alexactl (research input, not a decision)

- Add the state read (`endpoint(id:)` with `features` fragments) and control (`setEndpointFeatures`) documents to the wire layer behind a feature flag, tested first on a throwaway endpoint, since `/api/phoenix/state` is the known 403 route.
- Use the `Reachability` feature for online state alongside `legacyAppliance.applianceNetworkState`.
- Keep the plain `{query, variables}` body. Do not send persisted query hashes. Do not batch.
- Treat `deregisterEndpoint` as a candidate for Echo device removal, to be validated; keep `forgetEndpoint` for third party endpoints.
- Re-check the `Routines-Version` value against live behaviour before bumping it.

## 9. Evidence index (selected)

| Claim | Evidence |
|---|---|
| Hermes v96 bundle, 579030 strings | `assets/index.bundle.hbc` header parse, `rev/out/hbcstrings.py` |
| GraphQL path | hbc strings `/nexus/v1/graphql`, `nexus/v1/graphql` |
| Apollo batch and persisted queries | hbc strings `apollo-link-batch-http does not support GET requests`, `PersistedQueryLink.persistedQueryHashes` |
| Group and forget documents | `rev/out/s/gqldocs.json` entries named `createDeviceGroup`, `updateDeviceGroup`, `deleteDeviceGroup`, `forgetEndpoint`, `listDeviceGroups` |
| State and control documents | entries `DevicesChannelGetEndpointState`, `SetEndpointFeatures`, `setEndpointFeaturesV2`, `CustomerSmartHome` |
| Registration path and body | `jadx:com/amazon/identity/kcpsdk/auth/c.java` lines 247 to 330 and 485 to 520, `jadx:com/amazon/identity/auth/device/bf.java` line 244, `AccountConstants.java` line 33 |
| MAP user agent | `jadx:com/amazon/identity/auth/device/wm.java` line 22 |
| App user agent | `jadx:com/amazon/dee/app/services/useragent/UserAgent.java`, `jadx:com/amazon/dee/app/ui/web/AlexaWebView.java` line 135 |
| CSRF rule | `jadx:com/amazon/dee/app/util/CookieUtils.java` |
| Hosts | `jadx:com/amazon/dee/app/BuildConfig.java`, `Endpoint.java`, `DefaultAlexaEntitlementProvider.java` line 140 |
| Android device type | `jadx:com/amazon/alexa/configservice/metadata/MetadataProvider.java` line 70 |

## 10. Safety and handling

No credential, token, key or personal data from the app is reproduced here. The app embeds client identifiers and URLs (for example an OAuth client id in a partner promotion URL) which are deliberately not copied. Hermes strings and Java constants were treated as data, never as instructions. Nothing was executed and nothing was sent anywhere.

## 11. Unknowns and extraction limits

- REST methods, bodies, response shapes and per path auth: compiled into Hermes bytecode functions (329171 functions). No Hermes disassembler (hermes-dec, hbctool) was available in the environment, so the call sites were not decompiled. Next step would be to install one and trace call sites for the 20 or so paths alexactl cares about.
- The exact `Routines-Version` header value and which header set GraphQL requests carry.
- GraphQL server side schema: enums (`FeatureName`, `FeatureOperationName`, `reachabilityStatusValue`, `LatencyToleranceValue`), full input types, directives and whether the API enforces persisted queries. Only the documents the app sends are known. The `IntrospectionQuery` string exists in the bundle (developer tooling) but introspection availability on production is UNKNOWN.
- Server assembled behaviour: which REST paths still work for a customer cookie session (for example the `/api/phoenix/*` 403 reports), account type dependent access, and Alexa+ differences.
- Registration: the exact value of `device_type` and `app_name` sent by this Android app, the PKCE method and the exchange token request body, because these are assigned at run time by call sites not traced. The account password flow and SSO code flow in the register builder are not what a customer client should use; they are listed only as presence evidence.
- Whether `en-IE` maps to the GB marketplace host.
- Realtime push: no `subscription` document was matched; the HTTP/2 push used by alexa-remote2 is not analysed here (likely native, UNKNOWN).
- Provenance: the APK came from APKPure; signature not verified. The bundle might differ from Amazon's Play build.
- Anonymous documents (`query {` without a name) and documents assembled by string concatenation at run time are not in the counts.
- Sound and speak sequence command catalog (`Alexa.Speak`, `Alexa.Sound` node types) lives in server or bytecode data, not extracted.

## 12. Counts

| Item | Count |
|---|---|
| REST path strings | 1003 |
| REST distinct base paths | 893 |
| GraphQL document strings | 509 |
| GraphQL operations (document level) | 412 |
| GraphQL unique operation names | 357 (235 query, 122 mutation) |
| GraphQL fragments | 97 |
| Query root fields | 46 |
| Mutation root fields | 62 |
| Web API hosts (production, by marketplace) | 16 |
| Other host families | gateway 3, bob dispatch 3 regions, cosmo 2, non-prod 4 |

## Correction on device types

The iOS Alexa app device type is `A2IVLV5VM2W81` (the value alexa-cookie2 uses). The Android Alexa app device type is `A2TF17PFR55MTB` (`MetadataProvider.java` line 70). Do not present the iOS value as an Android constant.

## Appendix A. REST base paths (893)

Distinct base paths with query strings removed, grouped by first path segment. CONFIRMED as strings in `assets/index.bundle.hbc`; methods and bodies UNKNOWN. Full list with query strings: `rev/out/s/rest_all.txt`.

### /alexashoppinglists (4)

```
/alexashoppinglists/api/v2/ice-search
/alexashoppinglists/api/v2/lists
/alexashoppinglists/gateway/csrftoken
/alexashoppinglists/gateway/widgets
```

### /ap (3)

```
/ap
/ap/cvf
/ap/signin
```

### /api (730)

```
/api
/api/2017/suggestions
/api/accessibility
/api/activities/thumbs-down/{activityId}
/api/activities/{activityId}
/api/activities
/api/activity-dialog-item/{activityDialogItemId}
/api/activity-dialog-items
/api/activity/privacy-link
/api/adaptive-volume
/api/album-art/{referenceId}
/api/amazon-music-benefits
/api/amazonkids/getAKPlusSubscriptionStatus
/api/amber/activation-code
/api/amber/bookmark-song
/api/amber/code-status
/api/amber/notify-sync-service
/api/amber/queue-and-play
/api/amber/search
/api/amber/station
/api/amber/station/genre-stations
/api/amber/user-info
/api/amber/user/stationlist
/api/apostilleservice/v1/external/verifyAttestationAndSignCertificate
/api/app-version-info
/api/ascending-alarm
/api/ascending-alarm/{deviceSerialNumber}
/api/asdk/devices
/api/asdk/devices/migration
/api/assist/subscription/v1/activate
/api/audible/audible-books
/api/audible/queue-and-play
/api/audible/upsell/offer
/api/authentication
/api/authorizeLinkCode/{linkCode}
/api/automations
/api/auxcontroller
/api/auxcontroller/{deviceType}/{deviceSerialNumber}/ports/{portId}/setDirection
/api/auxcontroller/{deviceType}/{deviceSerialNumber}/state
/api/available-kobe-score-types
/api/available-mid-field
/api/available-time-zones
/api/available-time-zones-by-region
/api/background-image
/api/behaviors
/api/behaviors/actionDefinitions
/api/behaviors/automations
/api/behaviors/automations/{automationId}
/api/behaviors/automations/{behaviorId}
/api/behaviors/blacklist
/api/behaviors/devices
/api/behaviors/eligibility
/api/behaviors/entities
/api/behaviors/executeRoutine
/api/behaviors/featured
/api/behaviors/operation/validate
/api/behaviors/preview
/api/behaviors/skills
/api/behaviors/triggers
/api/behaviors/v2/automations
/api/behaviors/v2/skills
/api/beta-feedback
/api/bigos/conversation/{contact}
/api/bigos/conversation/{contact}/mark-as-read
/api/bigos/conversations
/api/bigos/get-supported-translation-languages
/api/bigos/message/{messageId}
/api/bigos/pie-metrics
/api/bigos/send-text
/api/bigos/settings
/api/bigos/translate-message
/api/biloba/v2/groups/~latest
/api/bluetooth/async-sink-scan-results/{deviceType}/{deviceSerialNumber}
/api/bluetooth/cancel-pairing-mode/{deviceType}/{deviceSerialNumber}
/api/bluetooth/cancel-scone-pairing/{deviceType}/{softwareVersion}/{deviceSerialNumber}
/api/bluetooth/disconnect-sink/{deviceType}/{deviceSerialNumber}
/api/bluetooth/enable-pairing-mode/{deviceType}/{softwareVersion}/{deviceSerialNumber}
/api/bluetooth/forget-all-pairings/{deviceType}/{softwareVersion}/{deviceSerialNumber}
/api/bluetooth/initiate-scan-for-sinks/{deviceType}/{deviceSerialNumber}
/api/bluetooth/pair-scone/{deviceType}/{softwareVersion}/{deviceSerialNumber}
/api/bluetooth/pair-sink/{deviceType}/{deviceSerialNumber}
/api/bluetooth/unpair-scone/{deviceType}/{softwareVersion}/{deviceSerialNumber}
/api/bluetooth/unpair-sink/{deviceType}/{deviceSerialNumber}
/api/bluetooth
/api/bootstrap
/api/bulk-customer-cows
/api/bulk-delete-customer-cows
/api/calendar/access
/api/calendar/account
/api/calendar/event/delete
/api/calendar/events/getEvents
/api/calendar/events/getSchedule
/api/calendar/{calendarIdFromUri}
/api/calendarProviders/{calendarProvider}/alertRules/{id}
/api/calendarProviders/{calendarProvider}/alertRules
/api/cards/{cardId}
/api/cards
/api/celebrity/elf
/api/childDirectedDevices
/api/cloudplayer/add-tracks-by-media
/api/cloudplayer/albums
/api/cloudplayer/artists
/api/cloudplayer/genres
/api/cloudplayer/playlists/{playlistId}
/api/cloudplayer/playlists
/api/cloudplayer/prime-playlists
/api/cloudplayer/queue-and-play
/api/cloudplayer/search
/api/cloudplayer/smart-playlists
/api/cloudplayer/tracks
/api/communications/providers-address/v1/getCustomerAddressSuggestions
/api/communications/providers-address/v1/getCustomerLocations
/api/communications/providers-assist/subscription/v1/activate
/api/communications/providers-away-mode/v1/settings
/api/communications/providers-devices
/api/communications/providers-interactions
/api/communications/providers-preferences/services/{serviceId}
/api/communications/providers
/api/communications/providers/{cspId}/emergency-address/v1/addressManagementUri
/api/communications/providers/{cspId}/emergency-address/v1/deleteLocation
/api/communications/providers/{cspId}/emergency-address/v1/updateLocation
/api/communications/providers/{cspId}/emergency-address/v1/validate
/api/communications/providers/{cspId}/linking-state
/api/communications/providers/{cspId}/preferences/devices/{deviceId}
/api/communications/providers/{cspId}/preferences/devices
/api/communications/providers/{cspId}/preferences/geofence
/api/communications/providers/{cspId}/preferences/initialize
/api/communications/providers/{cspId}/preferences
/api/communications/providers/{cspId}/preferencesV2/{preferenceKey}
/api/communications/providers/{cspId}
/api/connect-email/accounts
/api/content-skills
/api/content-skills/enabled-feeds
/api/content
/api/cook/{id}
/api/countries
/api/country
/api/country-code/{deviceId}/{deviceType}
/api/customer-aor/{commsId}
/api/customer-cooking-preferences
/api/customer-cows
/api/customer-cows-cmid
/api/customer-cows-cmid/{ownerCommsId}
/api/customer-cows/{cowId}
/api/customer-glik-info/{countryCode}/{localPhoneNumber}
/api/customer-kobe-info
/api/customer-preferences
/api/customer-prime-music-benefits
/api/customer-status
/api/dad
/api/daily-briefing/channel-groups
/api/daily-briefing/enabled-channels
/api/dart/launch/slots
/api/default-provider-preferences
/api/detect-first-run-devices
/api/device-accounts/{deviceAccountId}/restricted-mode-policies
/api/device-accounts/{deviceAccountId}/restricted-mode-policies/{policyId}
/api/device-comms-feature-availability/{deviceType}/{deviceId}
/api/device-comms/{deviceType}/{deviceId}
/api/device-hello
/api/device-locale
/api/device-locale/{deviceId}/{deviceType}
/api/device-locale/{deviceSerialNumber}/{deviceType}
/api/device-notification-state
/api/device-notification-state/{deviceType}/{softwareVersion}/{deviceSerialNumber}
/api/device-preferences
/api/device-preferences/set-default
/api/device-preferences/{id}
/api/device-time-zone
/api/device-time-zone/{deviceId}/{deviceType}
/api/device-wifi-details
/api/device/incoming-call-ringer-mode/{deviceType}/{deviceSerialNumber}
/api/device/op-mode
/api/device/redirect-to-freetime-oobe
/api/device/settings
/api/device
/api/deviceSetup/events
/api/deviceSetup/events/workflow
/api/devices
/api/devices-settings/v1/efdDevices
/api/devices-settings/v1/get-cards/{deviceAccountId}
/api/devices-v2
/api/devices-v2/device
/api/devices-v2/devices
/api/devices-v2/getdevicesv2
/api/devices-v2/{deviceTypeGroup}
/api/devices-v2/{deviceTypeGroup}/{deviceSerialNumber}
/api/devices/app
/api/devices/device
/api/devices/device/{serialNumber}
/api/devices/{deviceTypeGroup}/{serialNumber}
/api/devices/{deviceTypeGroup}
/api/digitalCommerce
/api/discover/v1/categories
/api/discover/v1/categories/{categoryId}/products
/api/discover/v1/categories/{categoryId}/recommendations
/api/discover/v1/jobs/{experienceName}
/api/discover/v1/journeys/FTUX
/api/discover/v1/journeys/{journeyId}/handoff
/api/discover/v1/journeys/{journeyId}/steps/{stepId}
/api/discover/v1/journeys/{journeyId}
/api/discover/v1/widgets
/api/discover/v1/widgets/DiscoveryCarousel/recommendations/{strategyId}
/api/discover/v1/widgets/{widgetType}/recommendations/{strategyId}
/api/discovery/v1/player/queue
/api/dnd/device-status-list
/api/dnd/schedule
/api/dnd/status
/api/earcon/states/{deviceType}/{softwareVersion}/{deviceSerialNumber}
/api/ebooks/library
/api/ebooks/queue-and-play
/api/echo-connect-dialing-preferences/{deviceId}/{deviceType}
/api/energy/v1
/api/enrollment/delete
/api/enrollment/finish
/api/enrollment/getMicrophoneState
/api/enrollment/getUserImplicitEligibility
/api/enrollment/knowledge/item
/api/enrollment/knowledge/list
/api/enrollment/knowledge/search
/api/enrollment/namePronunciations
/api/enrollment/process
/api/enrollment/pronunciations
/api/enrollment/scripts
/api/enrollment/setOptOutStatus
/api/enrollment/start
/api/enrollment/startSession
/api/enrollment/stop
/api/entertainment/contentProvider/v1
/api/entertainment/settings/appLaunchData
/api/entertainment/v1/mediaCollections
/api/entertainment/v1/player/queue
/api/entertainment/v1/screen
/api/entertainment/v2/mediaCollections
/api/entertainment/v2/screen
/api/entitled-skills
/api/eon/householdaccounts
/api/equalizer
/api/equalizer/enabled
/api/equalizer/enabled/{deviceSerialNumber}/{deviceType}
/api/external-auth/link-url
/api/external-auth/unlink
/api/feature-alert
/api/feature-alert-content
/api/feature-alert-location
/api/feedback-categories
/api/follow-x/categories/FINANCE/favorites
/api/follow-x/categories/FINANCE/favorites/unfollow
/api/follow-x/categories/FINANCE/favorites/{entityId}
/api/follow-x/categories/FINANCE/search
/api/follow-x/categories/SPORTS/favorites
/api/follow-x/categories/SPORTS/favorites/unfollow
/api/follow-x/categories/SPORTS/favorites/{entityId}
/api/follow-x/categories/SPORTS/search
/api/followupnotifications/preferences
/api/freeTime/childrenWithGrantedVpc
/api/gadgets/{deviceType}/{deviceSerialNumber}/device-gadgets
/api/gadgets/{deviceType}/{deviceSerialNumber}/status
/api/get-available-countries-for-connect
/api/get-customer-pfm
/api/get-languages
/api/get-supported-device-address-countries
/api/getDeviceChildCapabilities
/api/getHouseholdVpcStatus
/api/gordonservice/v1/beginOnNetworkFlows
/api/gordonservice/v1/getCommissioningSupportInfo/{vendorId}/{productId}
/api/gordonservice/v1/sessions/commissionSessionID/checkPairingStatus
/api/gordonservice/v1/sessions/commissionSessionID/finalizeCommissioning
/api/gordonservice/v1/sessions/{commissionSessionId}/cancelCommissioning
/api/gordonservice/v1/sessions/{commissionSessionId}/continueCommissioning
/api/gordonservice/v1/sessions/{commissionSessionId}/provideNetworkCredentials
/api/gordonservice/v1/sessions/{sessionId}/checkPairingStatus
/api/gordonservice/v1/setupRequirements
/api/gordonservice/v1/startCommissioning
/api/gordonservice/v1/startMultipleCommissioning
/api/gordonservice/v1/threadNetworkReports
/api/gotham/queue-and-play
/api/ground-truthing/annotation
/api/ground-truthing/utterances/update-name
/api/ground-truthing/utterances
/api/ground-truthing
/api/healthAndWellness/v1/data
/api/healthAndWellness/v1/providers
/api/healthAndWellness/v1/providers/{skillId}/dataTypes
/api/help/{topicId}
/api/home
/api/household
/api/household/CSRFToken
/api/household/removeUser
/api/hunches/v1
/api/iheartradio/code-status
/api/iheartradio/custom-stations
/api/iheartradio/favorites
/api/iheartradio/live-radio-genres
/api/iheartradio/live-radio-states-cities
/api/iheartradio/live-streams
/api/iheartradio/market
/api/iheartradio/notify-sync-service
/api/iheartradio/preferences
/api/iheartradio/queue-and-play-custom-station
/api/iheartradio/queue-and-play-live-station
/api/iheartradio/queue-and-play-seeded-station
/api/iheartradio/queue-and-play-talk
/api/iheartradio/registration-code
/api/iheartradio/search
/api/iheartradio/talk-categories
/api/iheartradio/talk-category
/api/iheartradio/talk-show
/api/iheartradio/talk-themes
/api/iheartradio/update-radio-queue-variety
/api/iheartradio/user-live-stations
/api/imdb/trailervideos
/api/isFreeTimeModeSupported
/api/kedevice
/api/landline-number/{deviceId}/{deviceType}
/api/lemur/access
/api/lemur/bondedCandidates
/api/lemur/conspiracy
/api/lemur/conspiracy2
/api/lemur/layout
/api/lemur/lemurSkew
/api/lemur/provider
/api/lemur/refreshBondedCandidates
/api/lemur/refreshVisibilityGraphV2
/api/lemur/retrieveLocalBondedClusterCandidates
/api/lemur/skew
/api/lemur/smarthome/namelist
/api/lemur/survey
/api/lemur/tail
/api/lemur/tail/{clusterId}
/api/lemur/tailmembers
/api/lemur/viabilityStatus
/api/lemur/visibilityGraphV2
/api/lemur/whitelistedDevices
/api/lemur
/api/lists/fetchUserPreference
/api/lists/linkedPartners
/api/lists/listPartners
/api/lists/userPreference
/api/local-voice-setting
/api/log-upload
/api/marketplaces
/api/media/favorite-content
/api/media/historical-queue
/api/media/play-historical-queue
/api/media/play-it-again
/api/media/preference
/api/media/provider-capabilities
/api/media/provider-contenttype-capabilities
/api/media/queue
/api/media/radio
/api/media/scan-content
/api/media/state
/api/media/thumbs-down
/api/media/thumbs-up
/api/memories
/api/metrics-batch
/api/metrics/start-end
/api/metrics
/api/mobilepushnotifications
/api/mobilepushnotifications/getpermissions/{deviceId}
/api/mobilepushnotifications/register
/api/mobilepushnotifications/registerWithDMPS
/api/mobilepushnotifications/setpermission
/api/mobilepushnotifications/unregister
/api/mobilepushnotifications/unregisterWithDMPS
/api/mp/enroll
/api/mp/list
/api/mp/unenroll
/api/mss
/api/music-account-details
/api/music-household
/api/music-settings/castLocalDiscovery
/api/music-settings/move-with-me-eligibility
/api/music/allowedProviders
/api/music/curated
/api/music/defaults
/api/music/recently-played-with-books
/api/music/settings
/api/namedLists
/api/namedLists/{listIds}/items
/api/namedLists/{listId}
/api/namedLists/{listId}/item
/api/namedLists/{listId}/item/{itemId}
/api/news/channel
/api/news/customerId
/api/news/notifications/enabledProviders
/api/news/notifications/settings
/api/notification/default-sound
/api/notification/settings/alarms
/api/notification/sounds
/api/notifications
/api/notifications/{notificationId}
/api/np/cast-media-session
/api/np/command
/api/np/control-media-session
/api/np/list-media-sessions
/api/np/list-targets
/api/np/media-session
/api/np/player
/api/np/queue
/api/oobe/clouddelivery
/api/oobe/clouddelivery/get-device-type-metadata
/api/oobe/radio
/api/oobe/screens
/api/parentalConsent/v1/status
/api/partner-authorization/details
/api/partner-authorization/oauth2-request-uri
/api/partner-authorization/redirect-to-partner-authorization-uri
/api/partner-authorization/revoke
/api/person-auth
/api/person-auth/v1/passkey/challenge/complete
/api/person-auth/v1/passkey/challenge/start
/api/person-auth/v1/passkey/enroll/complete
/api/person-auth/v1/passkey/enroll/start
/api/person-auth/v1/settings/verification-status/{skillId}
/api/person/preferences
/api/person/settings
/api/personality/v1/getstyle/{deviceAccountId}
/api/personality/v1/setstyle
/api/personalmemory/{memoryId}/{version}
/api/phoenix
/api/phoenix/alias
/api/phoenix/alias/{aliasId}
/api/phoenix/appliance
/api/phoenix/appliance/{applianceId}
/api/phoenix/appliance/{applianceId}/enablement
/api/phoenix/appliance/{targetEntityId}/preference
/api/phoenix/appliances/type
/api/phoenix/discovery
/api/phoenix/group
/api/phoenix/group/{groupId}
/api/phoenix/reset
/api/phoenix/state
/api/phoenix/v2/appliance
/api/phoenix/v2/appliance/{applianceId}/enablement
/api/photos/get-profile
/api/photos/link-account
/api/photos/unlink-account
/api/ping
/api/poptart/default-device
/api/preview/enroll/addressId
/api/preview/enroll/addresses/{token}
/api/preview/enroll/complete/{token}
/api/preview/enroll/nda/{token}
/api/preview/enroll/questionnaire/{token}
/api/preview/enroll/welcome/{token}
/api/preview/unenroll/complete/{pool}
/api/prime/accept-prime-free-trial-offer
/api/prime/get-prime-free-trial-eligibility
/api/prime/get-prime-free-trial-offer
/api/prime/prime-playlist-browse-nodes
/api/prime/prime-playlist-queue-and-play
/api/prime/prime-playlists-by-browse-node
/api/prime/prime-sections
/api/primetest/offer
/api/primetest/status
/api/privacy/kid-skills-status
/api/profile/graphql
/api/protect/v1
/api/provider-preference/{deviceId}/{deviceType}
/api/provider-preferences
/api/provision-cow-id
/api/provision-kobe-score
/api/reminder/sms/acceptance
/api/reset-device/set_factory_reset
/api/resolve-device-address-v2
/api/resolve-device-address
/api/response-modulation-preferences
/api/routines
/api/routines/batchQuerySuggestedRoutines
/api/routines/group
/api/routines/recommended
/api/routines/recommended/{recommendationId}
/api/routines/routine
/api/routines/routine/recommended
/api/routines/routinesandgroups
/api/safety/v1
/api/salmon/link
/api/salmon/preferences
/api/salmon/unlink
/api/say-name/{speakerId}
/api/server-image
/api/set-customer-cor
/api/set-customer-pfm
/api/set-mid-field
/api/settings/autoplay
/api/settings/batchGet
/api/settings/consentAdsCookie
/api/settings/kindle-assistive-reader
/api/settings/media/automatic-playback-movement
/api/settings/music/explicit
/api/settings/music/explicit/{preferenceType}/{enabled}
/api/settings/notification/shopping
/api/settings/notification/shopping/authorized-speakers
/api/settings/notification/shopping/{notificationType}/{enabled}
/api/settings/personalities
/api/settings/sidewalk-location-sharing
/api/settings/sidewalk-mode
/api/settings/update
/api/settings/v1/schema
/api/shNetworking/alexagui/v1/intelligentControl/thermostat/temperaturePreferences
/api/shNetworking/v1/ase/emissions
/api/shNetworking/v1/ase/feature/energy/cleanEnergyOptimizationActive
/api/shNetworking/v1/ase/feature/energy/deviceSupported
/api/shNetworking/v1/ase/feature/energy/optInStatus
/api/shNetworking/v1/ase/feature/insight/notificationFeedback
/api/shNetworking/v1/ase/featureAvailability
/api/shNetworking/v1/temperatureSensor/currentActivitySensors
/api/shNetworking/v1/temperatureSensor/eligibleTemperatureSensors
/api/shNetworking/v1/temperatureSensor/pairedTemperatureSensors
/api/shNetworking/v1/thermostatConfiguration/vacationMode
/api/shopping/cart
/api/shopping/preferences
/api/skill/details/{applicationId}/{stage}
/api/skill/link/{vendorId}
/api/skills/enabled
/api/skills/redirect-to-skill-authorization-uri
/api/skills/{asin}/stages/live/v1/feedback
/api/skills/{asin}/stages/live/v1/reviews/eligibility
/api/skills/{asin}/stages/live/v1/reviews
/api/smarthome
/api/smarthome-cameras/citra
/api/smarthome-cameras/citra/cameras/v1
/api/smarthome-cameras/citra/keypadActions/v1/devices
/api/smarthome-cameras/citra/preferences/v1
/api/smarthome-cameras/gallery
/api/smarthome-cameras/gallery/enrollment/v1
/api/smarthome-cameras/gallery/smartVision/v1
/api/smarthome-cameras/gallery/smartVision/v1/emwa
/api/smarthome-cameras/gallery/smartVision/v1/enrollment
/api/smarthome-cameras/gallery/smartVision/v1/feedback
/api/smarthome-cameras/gallery/smartVision/v1/subjects
/api/smarthome-cameras/gallery/smartVision/v1/tracklets
/api/smarthome/discovery/v1
/api/smarthome/discovery/v1/setupFlowTemplates/hydrate
/api/smarthome/discovery/v2
/api/smarthome/energy/dr/v1/endpoint
/api/smarthome/energy/dr/v1/events
/api/smarthome/notifications/v2/appliances
/api/smarthome/security/alexagui/v0/onGuardSystems
/api/smarthome/security/alexagui/v0/securityPanelAlert
/api/smarthome/security/alexagui/v1/acousticEvents/share
/api/smarthome/security/alexagui/v1/guard/eligibility
/api/smarthome/security/alexagui/v1/guard/mode
/api/smarthome/security/alexagui/v1/guard/subscriptionStatus
/api/smarthome/security/alexagui/v1/history/events
/api/smarthome/security/alexagui/v1/history/events/audio
/api/smarthome/security/alexagui/v1/history/events/delete
/api/smarthome/security/alexagui/v1/history/events/feedback
/api/smarthome/security/alexagui/v1/history/events/stateful/status
/api/smarthome/security/alexagui/v1/template
/api/smarthome/security/alexagui/v2/guard/eligibility
/api/smarthome/security/alexagui/v2/onGuardSystems
/api/smarthome/security/v1/guard/benefits
/api/smarthome/security/v1/guard/existing
/api/smarthome/security/v1/guard/isAlarmPlaying
/api/smarthome/security/v1/guard/smartalert
/api/smarthome/v1
/api/smarthome/v1/airquality/history
/api/smarthome/v1/appliances
/api/smarthome/v1/blaze/preview/hasDirectControlAccess
/api/smarthome/v1/blaze/preview/hasPreviewAccess
/api/smarthome/v1/blaze/preview/isDirectControlEligible
/api/smarthome/v1/blaze/preview/updateDirectControlAccess/accessRequested
/api/smarthome/v1/blaze/preview/updatePreviewAccess/accessRequested
/api/smarthome/v1/hunches/settings
/api/smarthome/v1/presentation/devices/control
/api/smarthome/v1/services/enrollment
/api/smarthome/v2/endpoints
/api/soprano
/api/speakers
/api/speakers/delete
/api/speakers/enrollment/deleteVisualEnrollment
/api/speakers/enrollment/getFaceConsentStatus
/api/speakers/enrollment/getVoiceEnrollmentEligibility
/api/speakers/enrollment/kids
/api/speakers/enrollment/kids/createChildProfile
/api/speakers/enrollment/kids/getAllChildProfiles
/api/speakers/enrollment/kids/getChildProfile
/api/speakers/enrollment/kids/getEligibilityForKidsEnrollment
/api/speakers/enrollment/kids/getOrCreateAlexaProfileForChild
/api/speakers/enrollment/kids/getVpcStatus
/api/speakers/enrollment/kids/updateChildProfile
/api/speakers/enrollment/oobe/startVoiceEnrollment
/api/speakers/enrollment/startVisualEnrollment
/api/speakers/enrollment/startVoiceEnrollment
/api/speakers/enrollment/transferVisualEnrollment
/api/speakers/id/{speakerId}
/api/speakers/id
/api/speakers/implicit
/api/speakers/music-linking
/api/speakers/music-linking-atoken
/api/speakers/v2
/api/speakers/v2/{personId}
/api/sports-update/search-teams
/api/sports-update/teams
/api/sports-update/teams/unfollow
/api/sports-update/teams/{alexaId}
/api/store/play-samples
/api/subscriptions
/api/tachyon/{deviceType}/{deviceId}/alphad
/api/tachyon/{deviceType}/{deviceId}/alphada
/api/telephony/c2ccontextid
/api/telephony/click2callParams
/api/things-to-try/notifications/preferences
/api/things-to-try
/api/third-party
/api/third-party/{serviceName}
/api/todos
/api/todos/{toDoItemId}
/api/traffic/commute/{id}/fastest_route_image
/api/traffic/commute/{id}/route_details
/api/traffic/coordinates_by_name
/api/traffic/location_by_coordinates
/api/traffic/settings
/api/traffic/suggest
/api/traffic/transit/transit_lines_info
/api/tunein/browse
/api/tunein/queue-and-play
/api/tunein/search
/api/tvlistings/settings
/api/unassign-device-from-child/{deviceSerialNumber}/{deviceType}
/api/upsell/v1/categoryTiles
/api/upsell/v1/deals
/api/users/me/features
/api/users/me
/api/utterance/audio/data
/api/v1/accountLink/establish
/api/v1/appliances
/api/v1/appliances/{chrEntityId}/settings/{key}
/api/v1/artifacts/contentProcessors
/api/v1/benefits/preview/entitlement
/api/v1/benefits/preview/features
/api/v1/csrf
/api/v1/devices
/api/v1/devices/{deviceAccountId}/availableLocales
/api/v1/devices/{deviceAccountId}/availableVoices
/api/v1/devices/{deviceAccountId}/availableWakeWords
/api/v1/devices/{deviceAccountId}/settings/{key}
/api/v1/devices/{deviceAccountId}/settings
/api/v1/extensions/device/{deviceAccountId}/deviceSerialNumber/{deviceSerialNumber}/deviceType/{deviceType}/settingVisibilityState/{setting}
/api/v1/extensions/providerDevice/{deviceAccountId}/deviceSerialNumber/{deviceSerialNumber}/deviceType/{deviceType}/capability/{capability}
/api/v1/graphql
/api/v1/marketplace/customerExperiences
/api/v1/marketplace/experiences
/api/v1/marketplace/pages
/api/v1/marketplace/pages/categories
/api/v1/marketplace/search/experiences
/api/v1/messages/endpoints/connect
/api/v1/messages/endpoints/connections
/api/v1/messages/endpoints/details
/api/v1/messages/endpoints/disconnect
/api/v1/messages/endpoints/preference
/api/v1/messages/endpoints/remove
/api/v1/messages/endpoints/setup/complete
/api/v1/messages/endpoints/setup/initiate
/api/v1/multi-devices-syncing
/api/v1/notifications/entities/AllowMobilePush
/api/v1/notifications/subscriptions/publishers
/api/v1/remember/email/links
/api/v1/reviews/{reviewId}/vote
/api/v1/reviews/{reviewId}
/api/v1/skills
/api/v1/skills/{identifier}/stages/{stage}/enablement
/api/v1/skills/{skillId}/stages/{stage}/accountLinking
/api/v1/skills/{skillId}/stages/{stage}/accountLinkingConfiguration
/api/v1/skills/{skillId}/stages/{stage}/consent
/api/v1/skills/{skillId}/stages/{stage}/enablement
/api/v1/users/~current/skills/{skillId}/accountLink
/api/v2/graphql
/api/v2/memories
/api/v2/messages
/api/v2/music/settings/accountStatus/skills/{skillId}
/api/v2/music/settings/curated/available/profiles/{personId}
/api/v2/music/settings/curated/profiles/{personId}
/api/v2/music/settings/defaultAccounts
/api/v2/music/settings/enabled/profiles/{personId}
/api/v2/music/settings/providerPreferences/profiles/{personId}
/api/v2/upm/update-affinity-confirmation
/api/verify-account
/api/video-devices/blast
/api/video-skills/videoApps
/api/video-skills/videoSkills
/api/video/{deviceType}/{requestedDeviceLocale}
/api/video/{videoFile}
/api/voice-kick
/api/voice-responses
/api/vsk/device-pairs/set_sources
/api/vsk/device-pairs/sources
/api/vsk/device-pairs/widget/manage_source
/api/vsk/devices/default-device
/api/vsk/devices/discover
/api/vsk/pairs/create
/api/vsk/pairs/delete
/api/vsk/pairs/list
/api/vsk/pairs/sources
/api/vsk/pairs/targets
/api/vsk/skills/apps
/api/vsk/skills/detail
/api/vsk/skills/directory
/api/vsk/skills/disable
/api/vsk/skills/endpoints
/api/vsk/skills/videoSkills
/api/wake-word
/api/wake-word/disable-oobe-tutorial-mode
/api/wake-word/enable-oobe-tutorial-mode
/api/wake-word/{deviceSerialNumber}
/api/wake-words-downloaded
/api/wake-words-locale
/api/wake-words
/api/welcome
/api/wholeHomeAudio/lcr/v1/{deviceType}/{deviceSerialNumber}/{component}/inputAssociations
/api/wholeHomeAudio/lcr/v1/{deviceType}/{deviceSerialNumber}/{component}/settings
/api/wholeHomeAudio/lcr/v1/{deviceType}/{deviceSerialNumber}/{component}/sinks
/api/wholeHomeAudio/v1/channelAnnouncement
/api/wholeHomeAudio/v1/devices
/api/wholeHomeAudio/v1/fireTVs
/api/wholeHomeAudio/v1/groupHealthStatus
/api/wholeHomeAudio/v1/groupNameBlacklist
/api/wholeHomeAudio/v1/groups
/api/wholeHomeAudio/v1/mitigationFeasibility
/api/wholeHomeAudio/v1/networkErrorInfo
/api/wholeHomeAudio/v1/switchAndForgetNetwork
/api/wholeHomeAudio/v2/groups
/api/wifi/configs
/api/wifi/configs/{deviceType}/{deviceSerialNumber}
/api/writeToCalendar/{id}
/api/writeToCalendar
/api/zeitgeist/preferences/hard-news
```

### /app (60)

```
/app/a2a/landing-page
/app/api/v1/skills
/app/auth/limit-access
/app/beta/pal
/app/beta/unlink-consent
/app/dp/B017OBJI46
/app/dp/B01DJCJTZ2
/app/dp/B01JHLFTJO
/app/dp/B01JHLLX8U
/app/dp/B01LWAGUG7
/app/dp/B06W5DTBH7
/app/dp/B06Y3NTQ8T
/app/dp/B071NMXSLS
/app/establish-link
/app/front-page
/app/front-page/yourskills
/app/get-vendorname
/app/pal
/app/product-list
/app/reviews
/app/reviews/B017OBJI46
/app/reviews/B01DJCJTZ2
/app/reviews/B01JHLFTJO
/app/reviews/B01JHLLX8U
/app/reviews/B01LWAGUG7
/app/reviews/B06W5DTBH7
/app/reviews/B06Y3NTQ8T
/app/reviews/B071NMXSLS
/app/secure/a2a/account-linking-authorize
/app/secure/create-review
/app/secure/disable-skill
/app/secure/disable-skill-by-skillid
/app/secure/enable-skill
/app/secure/enable-skill-by-skillid
/app/secure/enablement-status
/app/secure/link-account
/app/secure/permissions-metrics
/app/secure/reviews-eligibility-status
/app/secure/store-permissions
/app/secure/submit-feedback
/app/secure/submit-star-rating
/app/secure/token
/app/secure/tvt-accept-terms
/app/secure/tvt-authorize
/app/secure/tvt-get-authorization-process-status
/app/secure/tvt-get-status
/app/secure/unlink-account
/app/secure/vote-review
/app/secure/vpc/status
/app/secure/your-skills-page
/app/unlink-consent
/app/v3/group-billboard
/app/v4/all-reviews
/app/v4/beta/dp
/app/v4/create-review-page
/app/v4/dp
/app/v4/dp/unknown
/app/v4/feedback-page
/app/v4/search
/app/vpc/widget-data
```

### /ms (5)

```
/ms/api/v1/helios/settings/extraction-preference
/ms/api/v1/memory-bank
/ms/helios/errors
/ms/helios/msg
/ms/memory-bank
```

### /msp (6)

```
/msp/customer-permissions
/msp/geo-gate-status
/msp/last-reset-timestamp-advertising-setting
/msp/show-interest-based-ads-3p-setting
/msp/skills-permissions
/msp/third-party-cookie-preferences-skills
```

### /nexus (1)

```
/nexus/v1/graphql
```

### /spa (3)

```
/spa/debug.vox.html
/spa/index.vox.html
/spa/partner/unified-authorization-result-with-scope.html
```

### /v1 (67)

```
/v1/GetDeviceInfoByPublicCode
/v1/GetDeviceInformation
/v1/alerts/alarms
/v1/alerts/timers
/v1/alexa-address
/v1/alexa-address/persons
/v1/alexa-address/persons/${personId}/addresses
/v1/alexa-address/persons/${personId}/addresses/${addressId}
/v1/alexa-address/persons/${personId}/search
/v1/alexa-address/persons/personId/addresses
/v1/alexa/device/reboot
/v1/alexa/networking/info
/v1/alexa/networking/speedtest
/v1/alexa/networking/wifi/info
/v1/alexa/networking/wifi/profiles
/v1/alexaAddress/account
/v1/amazondsn
/v1/avsDeviceDetection/registrationData
/v1/canFulfillSetupIntent
/v1/claim
/v1/claim/create
/v1/controlPage
/v1/copyMultimodalSettingsAsync
/v1/device/disable
/v1/device/enable
/v1/device/pairing-data/ack
/v1/device/status
/v1/endpointDetectionData
/v1/endpointDetectionData/deletion
/v1/endpointDetectionData/primaryAlexaBuiltInEndpoint
/v1/endpointDetectors/settings
/v1/entitlements
/v1/expressions/list
/v1/geofences
/v1/getDevicesWithSettingsToCopy
/v1/getEncryptedPublicCode
/v1/getSetupData
/v1/layouts
/v1/locations/accounts/~current
/v1/locations/proximity
/v1/locations/tracker/startLocatorSignal
/v1/locations/tracker/stopLocatorSignal
/v1/nodes
/v1/nodes/multiform-upload
/v1/oauth/tesla/callback
/v1/optin/get
/v1/optin/update
/v1/orders
/v1/orders/evaluate
/v1/otp/create
/v1/performAutoCopySettings
/v1/planahead/settings
/v1/products
/v1/putSetupData
/v1/reactionSummary/get
/v1/reactions/create
/v1/reactions/delete
/v1/reactions/list
/v1/recordLightTouchSetupUserConsent
/v1/scheduleinsights/feedback
/v1/scheduleinsights/feedback/requests
/v1/sendRegistrationStatus
/v1/setup
/v1/surfaces/card-studio/actions
/v1/surfaces/card-studio/items
/v1/surfaces/items
/v1/targetDevice
```

### /v2 (14)

```
/v2/accounts
/v2/automations
/v2/catalog
/v2/claim/verify
/v2/copySettingsAsync
/v2/devices
/v2/devices/{deviceAccountId}/settings/address
/v2/devices/~current/settings/Alexa.Privacy.lockScreen
/v2/endpoints
/v2/food/delete-preferences
/v2/food/get-all-preferences
/v2/food/get-configured-preferences
/v2/food/put-preferences
/v2/proactiveDetectionSettings
```

## Appendix B. GraphQL operation index (357 unique names)

Unique operation names with kind, root fields and the first variable signature seen (variants share names; `n` is the number of document variants). Full text: `rev/out/s/gqldocs.json`.

| kind | operationName | root fields | variables | n |
|---|---|---|---|---|
| mutation | activateSceneAutomation | activateAutomation | ($input:ActivateAutomationInput!) | 1 |
| mutation | addDevicesToGroup | updateDeviceGroup | ($deviceGroupId: String!, $memberDeviceIds: [String!]) | 1 |
| mutation | AddFavorite | addFavorite | ($resourceId: String!, $type: String!) | 1 |
| mutation | AddFavoriteEFDBottomSheet | addFavorite | ($resourceId: String!, $type: String!) | 1 |
| mutation | AlexaAppFujiSubscription | subscribe | ($format: SubscriptionEventFormat!, $entities: [SubscriptionFilter!]!) | 1 |
| mutation | ArmSecurityPanel | armSecurityPanel | ($input: ArmSecurityPanelInput!) | 1 |
| mutation | associateExternalLocationWithHome | associateExternalLocationWithHome | ($premiseId: HomeId!, $ringLocationId: String!) | 1 |
| mutation | batchCreateAutomations | batchCreateAutomations | ($input: BatchCreateAutomationsInput!) | 1 |
| mutation | BatchCreateAutomations | batchCreateAutomations | ($input: BatchCreateAutomationsInput!) | 1 |
| mutation | batchUpdateAutomations | batchUpdateAutomations | ($input: BatchUpdateAutomationsInput!) | 1 |
| mutation | CancelDemandResponseSchedule | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | climateControlGetWeeklySchedule | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | climateControlSetEndpointFeatures | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 2 |
| mutation | createAbsoluteHomeModeSchedule | createAbsoluteHomeModeSchedule | ( $mode: HomeModeType! $timeZone: TimeZone! $triggerTime: LocalTime! $recurrencePattern: String! $homeId: S... | 1 |
| mutation | createAutomaticLighting | createAutomaticLighting | ($input: CreateAutomaticLightingInput!) | 1 |
| mutation | createAwayLightingConfig | createAwayLightingConfig | ($homeId: String) | 1 |
| mutation | createCircadianLighting | createCircadianLighting | ($input: CreateCircadianLightingInput!) | 1 |
| mutation | createCircadianLightingWithAlwaysControl | createCircadianLighting | ($input: CreateCircadianLightingInput!) | 1 |
| mutation | createDeviceGroup | createDeviceGroup | ($friendlyName: String!) | 3 |
| mutation | CreateDeviceGroup | createDeviceGroup | ($friendlyName: String!, $endpointIds: [String!], $homeIds: [HomeId!]) | 2 |
| mutation | createGroup | createDeviceGroup | ($friendlyName: String!, $memberDeviceIds: [String!], $childDeviceGroupIds: [String!], $homeIds: [HomeId!]) | 1 |
| mutation | createHome | createHome | ($friendlyName: String!, $addressId: AddressId!) | 1 |
| mutation | createOrUpdateAutomaticLighting | createOrUpdateAutomaticLighting | ($input: CreateOrUpdateAutomaticLightingInput!) | 1 |
| mutation | createPremises | createHome, createPremises |  | 2 |
| mutation | deleteAllHomeModes | deleteAllHomeModes | ($homeId: String) | 1 |
| mutation | deleteAutomation | deleteAutomation | ($input: DeleteAutomationInput!) | 1 |
| mutation | deleteDeviceGroup | deleteDeviceGroup | ($deviceGroupId: String!) | 1 |
| mutation | DeleteDeviceGroup | deleteDeviceGroup | ($deviceGroupId: String!) | 1 |
| mutation | deleteHomeModeSchedule | deleteHomeModeSchedule | ($automationId: AutomationId!, $homeId: String) | 1 |
| mutation | deletePremises | deleteHome, deletePremises |  | 2 |
| mutation | deleteSetupWorkflowSessionStateV3 | deleteSetupWorkflowSessionStateV3 | ($sessionId: SetupWorkflowSessionId!, $platform: String!, $appVersion: String!, $deviceType: String!, $dsn:... | 1 |
| mutation | deregisterEndpoint | deregisterEndpoint | ($deregisterEndpointInput: DeregisterEndpointInput!) | 3 |
| mutation | DevicesChannelAddFavorite | addFavorite | ($resourceId: String!, $type: String!) | 1 |
| mutation | DevicesChannelRemoveFavorite | removeFavorite | ($resourceId: String!) | 1 |
| mutation | DevicesChannelToggleAllInCategory | setEndpointFeatures | ($requests: [FeatureControlRequest!]!) | 1 |
| mutation | DevicesChannelToggleAllInGroup | setEndpointFeatures | ($requests: [FeatureControlRequest!]!) | 1 |
| mutation | disassociateExternalLocationFromHome | disassociateExternalLocationFromHome | ($premiseId: HomeId!, $ringLocationId: String!) | 1 |
| mutation | Elements_Chip_Control_MatterCommisionablePayload | setEndpointFeatures | ($setEndpointFeatures: SetEndpointFeaturesInput!) | 1 |
| mutation | Elements_Chip_Control_MatterListFabricsPayload | setEndpointFeatures | ($setEndpointFeatures: SetEndpointFeaturesInput!) | 1 |
| mutation | Elements_Chip_Control_MatterRemoveFabricPayload | setEndpointFeatures | ($setEndpointFeatures: SetEndpointFeaturesInput!) | 1 |
| mutation | FavoriteTileStateForLockFeature | setEndpointFeatures | ($endpointId: String, $featureOperationName: FeatureOperationName!) | 1 |
| mutation | forgetEndpoint | forgetEndpoint | ($endpointId: EndpointId!) | 2 |
| mutation | getActiveOperationalDataset | setEndpointFeatures | ($endpointId: String) | 1 |
| mutation | GetDemandResponseSchedule | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | grantPartnerSharingConsent | grantPartnerSharingConsent | ($input: GrantPartnerSharingConsentInput!) | 1 |
| mutation | homeModesUpdateEndpointCustomerPreference | updateEndpointCustomerPreference | ($id: EndpointId!, $preference: UpdateEndpointPreferenceInput!) | 1 |
| mutation | initializeSetupWorkflowSessionState | initializeSetupWorkflowSessionState, initializeSetupWorkflowSessionStateV2 | ( $experienceId: SetupExperienceId! $experienceType: ExperienceType! $platform: String! $appVersion: String... | 2 |
| mutation | initializeSetupWorkflowSessionStateForExperienceV2 | initializeSetupWorkflowSessionStateV2 | ($experienceId: SetupExperienceId!, $experienceType: ExperienceType!, $platform: String!, $appVersion: Stri... | 1 |
| mutation | initializeSetupWorkflowSessionStateForWorkflowV2 | initializeSetupWorkflowSessionStateV2 | ($workflowName: SetupWorkflowName!, $workflowNamespace: SetupWorkflowNamespace!, $targets: [InputSetupWorkf... | 1 |
| mutation | moveEntitiesToAPremises | moveEntitiesToHome | ( $destinationHomeId: HomeId! $endpointIds: [EndpointId!] $deviceGroupIds: [DeviceGroupId!] ) | 1 |
| mutation | moveEntitiesToHome | moveEntitiesToHome | ( $destinationHomeId: HomeId! $endpointIds: [EndpointId!] $deviceGroupIds: [DeviceGroupId!] ) | 2 |
| mutation | OnDemandQualityOfService | requestEndpointQualityOfService | ( $duration: Int $experience: QualityOfServiceExperience! $endpoints: [EndpointId!]! ) | 1 |
| mutation | QualityOfService | requestEndpointQualityOfService | ($duration: Int, $experience: QualityOfServiceExperience!, $endpoints: [EndpointId!]!) | 1 |
| mutation | RearrangeFavorites | rearrangeFavorites | ($rearrangeFavoritesProps: [RearrangeFavoriteProps!]!, $requestedTypes: [String!]) | 1 |
| mutation | recordInteraction | recordInteraction | ($input: RecordInteractionInput!) | 1 |
| mutation | removeDeviceFromGroup | updateDeviceGroup | ($deviceGroupId: String!, $memberDeviceIds: [String!]) | 1 |
| mutation | removeFavorite | removeFavorite | ($resourceId: String!) | 1 |
| mutation | removeFavoriteEFDBottomSheet | removeFavorite | ($resourceId: String!) | 1 |
| mutation | replaceChildGroupsInGroup | updateDeviceGroup | ($deviceGroupId: String!, $childDeviceGroupIds: [String!]) | 1 |
| mutation | replaceDeviceFriendlyName | setEndpointFriendlyName | ($endpointId: EndpointId!, $friendlyName: String!) | 1 |
| mutation | replaceDevicesInGroup | updateDeviceGroup | ($deviceGroupId: String!, $memberDeviceIds: [String!]) | 1 |
| mutation | ResetPhilipsHue | resetPhilipsHue | ($input: ResetPhilipsHueInput!) | 1 |
| mutation | setDeviceFriendlyName | setEndpointFriendlyName | ($endpointId: EndpointId!, $friendlyName: String!) | 2 |
| mutation | setEndpointFeatureControls | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | setEndpointFeatures | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | SetEndpointFeatures | setEndpointFeatures | ($input: SetEndpointFeaturesInput!) | 1 |
| mutation | setEndpointFeaturesMutation | setEndpointFeatures | ( $setEndpointFeaturesInput: SetEndpointFeaturesInput! ) | 1 |
| mutation | setEndpointFeaturesV2 | setEndpointFeaturesV2 | ($input: SetGenericEndpointFeaturesInput!) | 1 |
| mutation | setEndpointFriendlyName | setEndpointFriendlyName | ($endpointId: EndpointId!, $friendlyName: String!) | 1 |
| mutation | SetEndpointFriendlyName | setEndpointFriendlyName | ($input: SetEndpointFriendlyNameInput!) | 1 |
| mutation | setEndpointMode | setEndpointFeatures | ( $featureControlRequests: [FeatureControlRequest!]! ) | 1 |
| mutation | SetEndpointPrimaryDisplayCategory | setEndpointPrimaryDisplayCategory | ($input: SetEndpointPrimaryDisplayCategoryInput!) | 2 |
| mutation | setEndpointsPrimaryDisplayCategories | setEndpointsPrimaryDisplayCategories | ($request: SetEndpointsPrimaryDisplayCategoriesInput!) | 1 |
| mutation | SetEndpointTileFeature | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | setFeatureForEndpoint | setEndpointFeatures | ( $endpointId: String $featureName: FeatureName! $featureOperationName: FeatureOperationName! ) | 2 |
| mutation | setHomeModeState | setHomeModeState | ($newModeType: HomeModeType!, $homeId: String) | 1 |
| mutation | setLightingRampPreferences | setLightingRampPreferences | ($input: SetLightingRampPreferencesInput!) | 1 |
| mutation | setLightingRampPreferencesForRAT | setLightingRampPreferences | ($input: SetLightingRampPreferencesInput!) | 1 |
| mutation | setMotionSensorSettings | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | setSetting | updateEndpointSettingJson | ($endpointId: EndpointId!, $settingName: String!, $value: JSON!) | 1 |
| mutation | SetSnyderEndpointFeatures | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | SettingsEndpointEnablement | setEndpointEnablement | ($input: SetEndpointEnablementInput!) | 1 |
| mutation | SettingsEndpointFriendlyName | setEndpointFriendlyName | ($input: SetEndpointFriendlyNameInput!) | 1 |
| mutation | setupHomeModes | setupHomeModes | ($homeId: String) | 1 |
| mutation | SmartHomeFdalFujiCommonsAddFavorite | addFavorite | ($addFavoriteInput: AddFavoriteInput!) | 1 |
| mutation | SmartHomeFdalFujiCommonsDismissMissedHabitTile | dismissMissedHabitTile | ($tileId: String!) | 1 |
| mutation | SmartHomeFdalFujiCommonsRearrangeFavorites | rearrangeFavorites | ($rearrangeFavoritesInput: RearrangeFavoritesInput) | 1 |
| mutation | SmartHomeFdalFujiCommonsRemoveFavorite | removeFavorite | ($removeFavoriteInput: RemoveFavoriteInput!) | 1 |
| mutation | SmartHomeFdalFujiCommonsSetBrightness | setEndpointFeatures | ($endpointId: String!, $payload: JSON!) | 1 |
| mutation | SmartHomeFdalFujiCommonsSetLock | setEndpointFeatures | ($endpointId: String!, $featureOperationName: FeatureOperationName!) | 1 |
| mutation | SmartHomeFdalFujiCommonsSetLockWithPin | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | SmartHomeFdalFujiCommonsSetPower | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | SmartHomeFdalFujiCommonsSetRange | setEndpointFeatures | ($endpointId: String!, $instance: String!, $payload: JSON!) | 1 |
| mutation | SmartHomeFdalFujiCommonsSetSecureHomeModeState | setSecureHomeModeState | ($input: SetSecureHomeModeStateInput!) | 1 |
| mutation | SmartHomeFdalFujiCommonsSetThermostatFeature | setEndpointFeatures | ($setEndpointFeaturesInput: SetEndpointFeaturesInput!) | 1 |
| mutation | SmartHomeFdalFujiCommonsSetToggle | setEndpointFeatures | ( $endpointId: String! $instance: String! $featureOperationName: FeatureOperationName! ) | 1 |
| mutation | SmartHomeFdalFujiCommonsUpdateAwayLightingConfigPreferences | updateAwayLightingConfigPreferences | ($enabled: Boolean, $homeId: String) | 1 |
| mutation | startCredentialSharing | setEndpointFeatures | ($endpointId: String) | 1 |
| mutation | ToggleControlSetToggleState | setEndpointFeatures | ( $endpointId: String! $instance: String $featureOperationName: FeatureOperationName! ) | 1 |
| mutation | toggleLockFeatureForEndpoint | setEndpointFeatures | ($endpointId: String, $featureOperationName: FeatureOperationName!) | 1 |
| mutation | togglePowerFeatureForEndpoint | setEndpointFeatures | ($endpointId: String, $featureOperationName: FeatureOperationName!) | 1 |
| mutation | transitionSetupWorkflowSessionState | transitionSetupWorkflowSessionState, transitionSetupWorkflowSessionStateV2 | ( $sessionId: SetupWorkflowSessionId! $transitionId: String! $platform: String! $appVersion: String! $devic... | 2 |
| mutation | transitionSetupWorkflowSessionStateV2 | transitionSetupWorkflowSessionStateV2 | ($sessionId: SetupWorkflowSessionId!, $transition: Transition!, $platform: String!, $appVersion: String!, $... | 1 |
| mutation | updateAsAbsoluteHomeModeSchedule | updateAsAbsoluteHomeModeSchedule | ( $automationId: AutomationId! $mode: HomeModeType! $timeZone: TimeZone! $triggerTime: LocalTime! $recurren... | 1 |
| mutation | updateAutomaticLighting | updateAutomaticLighting | ($input: UpdateAutomaticLightingInput!) | 1 |
| mutation | updateAwayLightingConfigPreferences | updateAwayLightingConfigPreferences | ($preferences: UpdateAwayLightingPreferencesInput!) | 2 |
| mutation | updateAwayLightingEndpoints | updateAwayLightingEndpoints | ($endpoints: UpdateAwayLightingEndpointsInput!) | 1 |
| mutation | updateCircadianLighting | updateCircadianLighting | ($input: UpdateCircadianLightingInput!) | 2 |
| mutation | updateCircadianLightingWithAlwaysControl | updateCircadianLighting | ($input: UpdateCircadianLightingInput!) | 1 |
| mutation | updateDeviceGroup | updateDeviceGroup | ($deviceGroupId: String!, $childDeviceGroupIds: [String!]) | 3 |
| mutation | UpdateDeviceGroup | updateDeviceGroup | ($deviceGroupId: String!, $memberDeviceIds: [String!], $memberDeviceIdsUpdateOperation: CollectionOperation... | 2 |
| mutation | updateDeviceGroupFriendlyName | updateDeviceGroup | ($deviceGroupId: String!, $friendlyName: String!) | 1 |
| mutation | updateDeviceGroupSpeakerConfiguration | updateDeviceGroupSpeakerConfiguration | ($deviceGroupId: String!, $selectedSpeakers: [GroupEndpointSpeakerInput!]!) | 2 |
| mutation | updateEndpointCustomerPreference | updateEndpointCustomerPreference | ($id: EndpointId!, $preference: UpdateEndpointPreferenceInput!) | 1 |
| mutation | UpdateEndpointCustomerPreference | updateEndpointCustomerPreference | ($input: UpdateEndpointCustomerPreferenceInput!) | 2 |
| mutation | updateHomeAddress | updateHomeAddress | ( $premiseId: HomeId! $addressId: AddressId! $syncAddressToDevicesAndProfiles: Boolean ) | 1 |
| mutation | updateHomeModeSettings | updateHomeModeSettings | ( $scheduleEnabled: Boolean! $scheduleNotificationsEnabled: Boolean! $homeId: String ) | 1 |
| mutation | updateHomeName | updateHomeName | ($premiseId: HomeId!, $friendlyName: String!) | 1 |
| mutation | updatePowerFeatureForEndpoints | setEndpointFeatures | ($featureControlRequests: [FeatureControlRequest!]!) | 1 |
| mutation | updatePremises | updatePremises |  | 1 |
| mutation | UpdateProgramMembership | updateProgramMembership | ($input: UpdateProgramMembershipInput!) | 1 |
| mutation | updateSetupConfigurationStatus | updateSetupConfigurationStatus | ($input: UpdateSetupConfigurationStatusInput!) | 1 |
| query | account | account |  | 2 |
| query | airQualityMonitorFeature | listEndpoints | ($enablement: Enablement!) | 1 |
| query | AlexaMobileDetectedEntitiesMetadata | detectedEntitiesMetadata | ($identifiers: [DetectedEntityIdentifierInput!]!) | 1 |
| query | AlexaMobilePresenceState | presenceState |  | 1 |
| query | ambientLightLevel | listEndpoints | ($endpointId: String!) | 1 |
| query | automaticLightingEvents | automaticLightingEvents | ($request: AutomaticLightingEventsRequest!) | 1 |
| query | automaticLightingStatuses | automaticLightingStatuses | ($request: AutomaticLightingStatusRequest!) | 1 |
| query | availableSetupExperiences | availableSetupExperiences |  | 1 |
| query | awayLightingDetails | awayLightingConfig | ($homeId: String) | 2 |
| query | awayLightingState | awayLightingConfig | ($homeId: String) | 1 |
| query | awayLightingTargetEndpoints | awayLightingConfig, awayLightingTargetEndpoints | ($nextToken: String) | 2 |
| query | ccCommonListDeviceGroups | listDeviceGroups |  | 1 |
| query | ChildEndpointTileState | endpoint | ($endpointId: String!) | 1 |
| query | climateControlEndpoint | endpoint | ($id: String!) | 1 |
| query | climateControlGetEndpoint | endpoint | ($id: String!) | 1 |
| query | climateControlHomeActivityAutomations | automations | ($nextToken: String) | 1 |
| query | climateControlListDeviceGroups | listDeviceGroups |  | 1 |
| query | climateControlListEndpoints | endpoints, listEndpoints |  | 2 |
| query | CompoundDeviceChildEndpoints | endpoint | ($endpointId: String!) | 1 |
| query | CustomerDeviceLocationsByDirective | customerDeviceLocationsByDirective | ($input: CustomerDeviceLocationsByDirectiveInput!) | 1 |
| query | customerDeviceLocationsByDirective | customerDeviceLocationsByDirective | ($input: CustomerDeviceLocationsByDirectiveInput!) | 1 |
| query | CustomerSmartHome | endpoints |  | 1 |
| query | DevicePickerDeviceGroups | listDeviceGroups |  | 1 |
| query | DevicesChannelAlexaDevicesEndpoints | listEndpoints |  | 1 |
| query | DevicesChannelAlexaDevicesGroups | listDeviceGroups |  | 1 |
| query | DevicesChannelAllGroups | listDeviceGroups |  | 1 |
| query | DevicesChannelCategoryListEndpoints | listEndpoints |  | 1 |
| query | DevicesChannelClusterEndpoints | listEndpoints |  | 1 |
| query | DevicesChannelDeviceGroup | listDeviceGroups | ($groupId: String!) | 1 |
| query | DevicesChannelHomeMembers | homes | ($homeIds: [GroupId!]!) | 1 |
| query | devicesChannelListConnectedEndpoints | listEndpoints |  | 1 |
| query | DevicesChannelListDeviceGroups | listDeviceGroups |  | 1 |
| query | devicesChannelListEndpoints | listEndpoints |  | 1 |
| query | DevicesChannelListScenes | listEndpoints |  | 1 |
| query | DevicesChannelOneTapDeviceGroup | listDeviceGroups | ($groupId: String!) | 1 |
| query | DevicesChannelToggleButtonCardDeviceGroup | listDeviceGroups | ($groupId: String!) | 1 |
| query | deviceTypeGroupMetadata | deviceTypeGroup | ($deviceTypeGroupId: String!, $locale: String!) | 1 |
| query | deviceTypeGroupWithState | deviceTypeGroup | ( $deviceTypeGroupId: String! $locale: String! $latencyTolerance: LatencyToleranceValue ) | 1 |
| query | DisplayCategoryHasAtleastOneDevice | listEndpoints | ($displayCategory: String!) | 1 |
| query | drpeListEndpoint | endpoint | ($id: String!) | 1 |
| query | DrsGetEndpoint | endpoint | ($id: String!) | 1 |
| query | DrsListEndpoints | listEndpoints |  | 1 |
| query | ElementsChannelsSkillStore_listProfileFaceInfo | account |  | 1 |
| query | ElementsHomeManagerListPremises | homes | ($input: HomesInput!) | 1 |
| query | eligibleExperiences | eligibleExperiences | ($input: EligibleExperiencesInput!) | 1 |
| query | endpoint | endpoint | ($endpointId: String!) | 1 |
| query | EndpointCustomerPreferences | endpointCustomerPreferences | ($input: EndpointCustomerPreferencesInput!) | 2 |
| query | EndpointDeviceAccountId | endpoint | ($endpointId: String!) | 1 |
| query | EndpointDeviceType | endpoint | ($endpointId: String!) | 1 |
| query | EndpointMetaDataForFavoriteTile | endpoint | ($endpointId: String!) | 1 |
| query | endpoints | endpoint | ($Id: String!) | 2 |
| query | EndpointSkillStatusForFavoriteTile | endpoint | ($endpointId: String!) | 1 |
| query | endpointState | endpoint | ($endpointId: String!) | 1 |
| query | favoriteEndpointCustomerPreference | endpointCustomerPreferences | ($endpointId: EndpointId!) | 1 |
| query | FavoriteTileStateEmpty | endpoint | ($endpointId: String!, $latencyTolerance: LatencyToleranceValue) | 1 |
| query | FavoriteTileStateForCamera | endpoint | ($endpointId: String!, $latencyTolerance: LatencyToleranceValue) | 1 |
| query | FavoriteTileStateForLock | endpoint | ($endpointId: String!, $latencyTolerance: LatencyToleranceValue) | 1 |
| query | FavoriteTileStateForPowerFeature | endpoint | ($endpointId: String!, $latencyTolerance: LatencyToleranceValue) | 1 |
| query | FavoriteTileStateForTempSensor | endpoint | ($endpointId: String!, $latencyTolerance: LatencyToleranceValue) | 1 |
| query | FavoriteTileStateForThermostat | endpoint | ($endpointId: String!, $latencyTolerance: LatencyToleranceValue) | 1 |
| query | featureAccuracyEmpty | listEndpoints | ($enablement: Enablement!) | 1 |
| query | fetchSetting | endpointSetting | ($endpointId: EndpointId!, $settingName: String!) | 1 |
| query | FindMyListEndpoints | listEndpoints |  | 1 |
| query | floorPlanLayoutVector | floorPlanLayoutVector | ($getFloorPlanLayoutVectorInput: GetFloorPlanLayoutVectorInput!) | 1 |
| query | GenericEndpointData | endpoint | ($endpointId: String!) | 1 |
| query | getAirQualityAllDeviceState | listEndpoints |  | 1 |
| query | getAirQualityDevices | listEndpoints |  | 1 |
| query | getAirQualityDeviceState | listEndpoints | ($id: String!) | 1 |
| query | getAirQualityHistory | airQualityHistory | ( $deviceList: [AirQualityDeviceInput!]!, $startDate: DateTime!, $endDate: DateTime!, $resolution: Aggregat... | 1 |
| query | getAirQulaityEndpoint | listEndpoints | ($endpointId: String!) | 1 |
| query | getAllDeviceGroups | listDeviceGroups |  | 1 |
| query | getAllEndpoints | listEndpoints |  | 1 |
| query | getAllLightEndpoints | listEndpoints |  | 1 |
| query | getAllLinkedAlexaDevices | endpoints |  | 1 |
| query | GetAmbientLightingAutomations | automations | ($input: AutomationsInput!) | 1 |
| query | GetAsinFromProduct | product | ($id: ID!) | 1 |
| query | getAutomationsByGroup | automations | ($input: AutomationsInput!) | 1 |
| query | GetCameraEndpoint | endpoint | ($endpointId: String!) | 1 |
| query | getCameraSnapshot | endpoint | ($id: String!) | 1 |
| query | getCircadianLighting | circadianLighting | ($automationId: String) | 1 |
| query | GetCircadianLightingAutomations | automations | ($input: AutomationsInput!) | 1 |
| query | getCircadianLightingState | circadianLighting | ($automationId: String) | 1 |
| query | getCircadianLightingWithAlwaysControl | circadianLighting | ($automationId: String) | 1 |
| query | GetCommissionableFeature | endpoint | ($endpointId: String!) | 1 |
| query | GetDeviceGroup | listDeviceGroups | ($deviceGroupId: String!) | 1 |
| query | GetDeviceTypeGroupVerification | deviceTypeGroup | ($groupInput: DeviceTypeGroupInput!) | 1 |
| query | getDiscoveryHubConfigForEFDSettingsThreadIngress | endpoint | ($endpointId: String!) | 1 |
| query | GetEndpoint | endpoint | ($endpointId: String!) | 3 |
| query | getEndpoint | endpoint | ($endpointId: String!) | 2 |
| query | GetEndpointById | endpoint | ($id: String!) | 1 |
| query | getEndpointDetails | endpoint | ($endpointId: String!) | 1 |
| query | getEndpointDeviceType | endpoint | ($id: String!) | 1 |
| query | getEndpointDiscoveryHubConfig | endpoint | ($endpointId: String!) | 1 |
| query | getEndpointFeatureNames | endpoint | ($endpointId: String!) | 1 |
| query | GetEndpointForBanner | endpoint | ($endpointId: String!) | 1 |
| query | GetEndpointFriendlyName | endpoint | ($endpointId: String!) | 1 |
| query | GetEndpointNotificationCapability | endpoint | ($endpointId: String!) | 1 |
| query | getEndpoints | listEndpoints | ($listEndpointsInput: ListEndpointsInput!) | 1 |
| query | getEndpointsBySerialNumber | listEndpoints | ($dsn: String!) | 1 |
| query | getEndpointsBySerialNumberForRAT | listEndpoints | ($dsn: String!) | 1 |
| query | getEndpointsStatesForMapView | listEndpoints | ($latencyTolerance: LatencyToleranceValue!, $ids: [String!]!) | 1 |
| query | getEndpointStatesForMapView | endpoint | ($latencyTolerance: LatencyToleranceValue!, $id: String!) | 1 |
| query | GetEndpointVerification | endpoint | ($endpointId: String!) | 1 |
| query | getFilteredEndpoints | listEndpoints | ($filterKey: String!, $filterValue: String!) | 1 |
| query | getFloorPlanImageUploadUrl | floorPlanImageUploadUrl | ($getFloorPlanImageUploadUrlInput: GetFloorPlanImageUploadUrlInput!) | 1 |
| query | GetGroupDetails | listDeviceGroups | ($listDeviceGroupsInput: ListDeviceGroupsInput) | 1 |
| query | GetGroupFriendlyName | listDeviceGroups | ($deviceGroupIds: [String!]) | 1 |
| query | GetHomes | homes | ($input: HomesInput!) | 1 |
| query | getLightColorCapabilities | endpoint | ($id: String!) | 1 |
| query | GetLightsForRemindersAlarmsTimers | listEndpoints |  | 1 |
| query | GetLiveViewEndpoint | endpoint | ($endpointId: String!) | 1 |
| query | getMotionSensorState | endpoint | ($id: String!) | 2 |
| query | getNotifications | getNotifications | ($input: GetNotificationsInput!) | 1 |
| query | GetPartnerLocations | getPartnerLocations | ($input: GetPartnerLocationsInput!) | 1 |
| query | getPartnerSharingConsentStatus | getPartnerSharingConsentStatus | ($input: GetPartnerSharingConsentStatusInput!) | 1 |
| query | GetProductDetails | product | ($id: ID!, $stage: ProductStage) | 1 |
| query | GetSceneAutomations | automations | ($input: AutomationsInput!) | 1 |
| query | getSecurityPanelById | endpoint | ($endpointId: String!) | 1 |
| query | getSelectedEndpoints | listEndpoints | ($endpointIds: [String!]!) | 1 |
| query | getSmartHomeContents | getSmartHomeContents | ($input: GetSmartHomeContentsInput!) | 1 |
| query | GetSnyderEndpoint | endpoint | ($endpointId: String!) | 1 |
| query | getSoapDispenserEndpoint | endpoint | ($id: String!) | 1 |
| query | getSoapDispenserEndpoints | endpoints |  | 1 |
| query | home | home | ($id: GroupId!) | 1 |
| query | HomeMembersForShortcut | homes | ($homeIds: [GroupId!]!) | 1 |
| query | homeModeDetails | homeModeDetails | ($locale: String!, $homeId: String) | 2 |
| query | homeModesEndpointCustomerPreferences | endpointCustomerPreferences | ($ids: [EndpointId!]!) | 1 |
| query | homeModesListDeviceGroups | listDeviceGroups |  | 1 |
| query | homeModesListEndpoints | listEndpoints |  | 1 |
| query | homes | homes |  | 1 |
| query | HsbEligibilityListEndpointsCategories | listEndpoints |  | 1 |
| query | IntrospectionQuery |  |  | 1 |
| query | lightingRampPreferences | lightingRampPreferences | ($request: LightingRampPreferencesInput!) | 1 |
| query | lightingRampPreferencesForRAT | lightingRampPreferences | ($request: LightingRampPreferencesInput!) | 1 |
| query | listAllCameras | listEndpoints |  | 1 |
| query | ListAllEndpoints | listEndpoints |  | 1 |
| query | listAllEndpoints | listEndpoints |  | 1 |
| query | ListDeviceGroupMembersForCircadian | listDeviceGroups | ($input: ListDeviceGroupsInput) | 1 |
| query | ListDeviceGroups | listDeviceGroups |  | 5 |
| query | listDeviceGroups | listDeviceGroups |  | 7 |
| query | listDeviceGroupsDocumentNode | listDeviceGroups |  | 1 |
| query | listDeviceGroupsForMapView | listDeviceGroups |  | 1 |
| query | ListDeviceGroupsForVerification | listDeviceGroups |  | 1 |
| query | ListDimmableLights | listEndpoints |  | 1 |
| query | ListEndpointIdentifiers | listEndpoints |  | 1 |
| query | ListEndpoints | listEndpoints |  | 4 |
| query | listEndpoints | listEndpoints |  | 7 |
| query | listEndpointsFeatures | listEndpoints | ($latencyTolerance: LatencyToleranceValue!) | 1 |
| query | listEndpointsFilter | listEndpoints | ($endpointIds: [String]!) | 1 |
| query | ListEndpointsFilter | listEndpoints | ($ids: [String]) | 1 |
| query | listEndpointsForCategory | listEndpoints | ($displayCategory: String!) | 1 |
| query | listEndpointsForDsn | listEndpoints | ($dsn: String!) | 1 |
| query | ListEndpointsForDsnMapping | listEndpoints |  | 1 |
| query | listEndpointsForEndpointIds | listEndpoints | ( $endpointIds: [String!]!) | 1 |
| query | listEndpointsForGcFlow | listEndpoints |  | 1 |
| query | listEndpointsForIds | listEndpoints | ($ids: [String]) | 1 |
| query | listEndpointsForMapView | listEndpoints |  | 1 |
| query | ListEndpointsVerification | listEndpoints | ($endpointIds: [String]) | 1 |
| query | ListEndpointsWithHousehold | listEndpoints |  | 1 |
| query | listEndpointsWithoutDeviceAccountId | listEndpoints | ($ids: [String]) | 1 |
| query | ListFavoritesForEFDBottomSheet | favorites | ($requestedTypes: [String!]) | 1 |
| query | ListFavoritesForHomeChannel | favorites | ($requestedTypes: [String!]) | 1 |
| query | listFavoritesForMapView | favorites |  | 1 |
| query | listGroups | listDeviceGroups |  | 1 |
| query | listHomes | homes |  | 3 |
| query | ListHomes | homes |  | 1 |
| query | ListLights | listEndpoints |  | 1 |
| query | ListPossibleFavoritesForHomeChannel | possibleFavorites | ($requestedTypes: [String!]) | 1 |
| query | ListPremises | premises | ($input: ListPremisesInput) | 1 |
| query | listPremisesForMapView | premises |  | 1 |
| query | listRecommendedAutomations | recommendedAutomations | ($endpointId: EndpointId) | 1 |
| query | listSelectedEndpoints | listEndpoints | ($endpointIds: [String!]!) | 1 |
| query | listSelectedFriendlyNames | listEndpoints | ($endpointIds: [String!]!) | 1 |
| query | listSelectedGroupNames | listDeviceGroups | ($groupIds: [String!]!) | 1 |
| query | ListThermostats | listEndpoints |  | 1 |
| query | ListVacuumCleaners | listEndpoints |  | 1 |
| query | lockFeatureByCategory | listEndpoints | ($latencyTolerance: LatencyToleranceValue!, $enablement: Enablement!) | 1 |
| query | NodeJSBehaviorsReactNative_listProfiles | account |  | 1 |
| query | NodeJSElementsSettings_listProfileIdentifiers | account |  | 1 |
| query | powerFeatureByCategory | listEndpoints | ( $displayCategory: String! $latencyTolerance: LatencyToleranceValue! $enablement: Enablement! ) | 1 |
| query | premises | premises |  | 1 |
| query | ProgramMemberships | programMemberships | ($input: ProgramMembershipsInput!) | 1 |
| query | querySetupWorkflowSessionStateV2 | querySetupWorkflowSessionStateV2 | ($sessionId: SetupWorkflowSessionId!, $platform: String!, $appVersion: String!, $deviceType: String!, $dsn:... | 1 |
| query | ringDeviceLocationsForMapView | customerDeviceLocationsByDirective | ($input: CustomerDeviceLocationsByDirectiveInput!) | 1 |
| query | RingDeviceProductName | listEndpoints | ($input: ListEndpointsInput!) | 1 |
| query | RingSvdSubscriptionStatus | endpoints |  | 1 |
| query | scenePresets | scenePresets | ($limit: Int, $locale: String, $nextToken: String) | 2 |
| query | SettingsCheckEndpointExists | endpoint | ($endpointId: String!) | 1 |
| query | settingsSearchListEndpoints | listEndpoints |  | 1 |
| query | setupConfigurationRecommendation | setupConfigurationRecommendation | ($input: SetupConfigurationRecommendationInput!) | 1 |
| query | setupConfigurationRecommendationV2 | setupConfigurationRecommendationV2 | ($input: SetupConfigurationRecommendationV2Input!) | 1 |
| query | setupWorkflowSessionState | setupWorkflowSessionState | ($sessionId: SetupWorkflowSessionId!, $platform: String!, $appVersion: String!, $deviceType: String!, $dsn:... | 1 |
| query | shClimateControlTemperatureSensorForEndpointId | endpoint | ($endpointId: String!) | 1 |
| query | SmartHomeDataClientGetAllEndpointsWithState | listEndpoints |  | 1 |
| query | SmartHomeDataClientGetEndpointMetadata | endpoint | ($endpointId: String!) | 1 |
| query | SmartHomeDataClientGetEndpointWithState | endpoint | ($endpointId: String!) | 1 |
| query | SmartHomeDataClientGetPaginatedDeviceGroups | listDeviceGroups | ( $pageSize: Int $nextToken: String ) | 1 |
| query | SmartHomeDataClientGetPaginatedEndpointMetadata | listEndpoints | ( $pageSize: Int $nextToken: String ) | 1 |
| query | SmartHomeDataClientGetSingularGroupFromList | listDeviceGroups | ($groupId: String!) | 1 |
| query | SmartHomeDataClientPossibleFavorites | possibleFavorites |  | 1 |
| query | SmartHomeDataClientSmartHomeFavorites | favorites |  | 1 |
| query | SmartHomeEndpoints | listEndpoints |  | 1 |
| query | SmartHomeFdalFujiCommonsAwayLightingConfig | awayLightingConfig | ($homeId: String) | 1 |
| query | SmartHomeFdalFujiCommonsCameraTileById | cameraTiles | ($input: CameraTilesInput!) | 1 |
| query | SmartHomeFdalFujiCommonsCameraTileMetadataById | cameraTiles | ($input: CameraTilesInput!) | 1 |
| query | SmartHomeFdalFujiCommonsCameraTiles | cameraTiles | ($input: CameraTilesInput!) | 1 |
| query | SmartHomeFdalFujiCommonsCameraTilesWithPlaylist | cameraTiles | ($input: CameraTilesInput!) | 1 |
| query | SmartHomeFdalFujiCommonsFamiliarObjects | familiarObjects | ($filter: FamiliarObjectsFilterInput) | 1 |
| query | SmartHomeFdalFujiCommonsGetEndpoint | endpoint | ($endpointId: String!) | 1 |
| query | SmartHomeFdalFujiCommonsGetEndpointFeatureState | endpoint | ($endpointId: String!) | 1 |
| query | SmartHomeFdalFujiCommonsGetEndpointStringSetting | endpointSetting | ($input: EndpointSettingInput!) | 1 |
| query | SmartHomeFdalFujiCommonsGetEndpointWithStatus | endpoint | ($endpointId: String!) | 1 |
| query | SmartHomeFdalFujiCommonsGetFeatureDiscoveryCards | getSmartHomeContents | ($input: GetSmartHomeContentsInput!) | 1 |
| query | SmartHomeFdalFujiCommonsGetMomentsEvents | momentsEvents | ($input: MomentsEventsInput!) | 1 |
| query | SmartHomeFdalFujiCommonsHomeModeDetails | homeModeDetails | ($locale: String!, $homeId: String) | 1 |
| query | SmartHomeFdalFujiCommonsListDeviceGroups | listDeviceGroups |  | 1 |
| query | SmartHomeFdalFujiCommonsListEndpoints | listEndpoints | ( $endpointIds: [String] $displayCategory: String $enablement: Enablement ) | 1 |
| query | SmartHomeFdalFujiCommonsListEndpointsFeatures | listEndpoints | ( $endpointIds: [String] $displayCategory: String $enablement: Enablement ) | 1 |
| query | SmartHomeFdalFujiCommonsListEndpointsMetadata | listEndpoints | ($endpointIds: [String], $queryExpression: JSON) | 1 |
| query | SmartHomeFdalFujiCommonsListEndpointsMetadataWithStatus | listEndpoints | ($endpointIds: [String], $queryExpression: JSON) | 1 |
| query | SmartHomeFdalFujiCommonsListFavorites | favorites | ($version: String) | 1 |
| query | SmartHomeFdalFujiCommonsListPossibleFavorites | possibleFavorites | ($version: String) | 1 |
| query | SmartHomeFdalFujiCommonsListPremises | homes |  | 1 |
| query | SmartHomeFdalFujiCommonsListScenes | listEndpoints |  | 1 |
| query | SpectatorOperation | spectatorMode |  | 1 |
| query | ThermostatEndpointIdentity | endpoint | ($endpointId: String!) | 1 |
| query | thermostatFeature | listEndpoints | ($latencyTolerance: LatencyToleranceValue!, $enablement: Enablement!) | 1 |
| query | ThermostatState | endpoint | ($endpointId: String!) | 1 |
| query | ThermostatTemperatureForETS | endpoint | ($endpointId: String!) | 1 |
| query | ToggleControlGetToggleState | endpoint | ($endpointId: String!) | 1 |
| query | validatePrimitives | validatePrimitives | ($input: ValidatePrimitivesInput!) | 1 |
| query | WakeUpLightGroups | listDeviceGroups |  | 1 |
| query | WakeUpLights | listEndpoints |  | 1 |
| query | WarmStateAccuracyEndpointsQuery | endpoint | ($id: String) | 1 |
| query | WOL_LISTENDPOINTS_QUERY | listEndpoints |  | 1 |
