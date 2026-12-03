# Room data: where it lives and how to map it

Status note (added later): superseded in part. The `room` field was removed and replaced by `groups` (the names of all groups a device belongs to); see [../reference/ops/usage.md](../reference/ops/usage.md) and [../todo.md](../todo.md). The live probe questions below are still open.

Date: 2026-11-30. Method: offline only (recorded redacted fixtures, wire schemas, `node_modules/alexa-remote2` 8.1.1 source, public web sources). No call to Amazon, no user session.

## Summary

`room` is empty because alexactl reads it from fields that do not exist: `deviceLocationName` on Echo devices and nothing at all on endpoints. In the Alexa app a room is a device group. The best-supported source is the `listDeviceGroups` GraphQL query alexactl already runs: a device belongs to the room whose group lists its endpoint id in `memberDevices.items[].id`. Group data carries no type or `isRoom` marker (recorded: only `id`, `friendlyName`, `memberDevices`, `childDeviceGroups`), so "which groups are rooms" cannot be read from the data. Recommendation: derive `room` from group membership (inverse map), show all groups a device is in when there are several, and treat "room vs. functional group" as unresolved (see Open questions).

## What the recorded data shows

- Echo devices, `tests/support/fixtures/recorded/devices.json` (17 devices, `getDevices`): keys are `accountName, appDeviceList, associatedUnitIds, capabilities, charging, clusterMembers, deviceAccountId, deviceFamily, deviceOwnerCustomerId, deviceType, deviceTypeFriendlyName, essid, language, macAddress, online, parentClusters, postalCode, registrationId, remainingBatteryLevel, serialNumber, softwareVersion`. No `deviceLocationName`, no room. `associatedUnitIds` is `null` on the ones sampled (it is the Alexa Smart Properties "unit" = room concept, see below; empty for a consumer account). The recorded note says the same.
- Endpoints, `endpointsGraphql.json` (11 of 96 sampled): every key path was enumerated. The only candidates are `legacyAppliance.relations[]` (`relatedEntityType`, `relationshipEntity.{relationshipType,destination.{entityType,id,metadata}}`), `legacyAppliance.connectedVia`, `customerPreference`, `entityPairs`. `relations` appears on one endpoint (008, a camera) twice, both `PARENT` / `IsComponentOf`, i.e. device components, not rooms. No `location`, `room`, `unit`, `associatedUnits` key anywhere. alexactl's current query (`SmartHomeEndpointsGraphQlQuery` in alexa-remote2) does not request any such field, so absence in the response only proves the query does not ask for it, not that the schema lacks it.
- Groups, `groups.json` (7 groups, the whole account): group keys are exactly `id, friendlyName, memberDevices, childDeviceGroups`. No type, kind, `isRoom`, `groupType`, `applianceGroupType`. `childDeviceGroups` is empty on all 7. 33 member ids, 33 unique, all of the form `amzn1.alexa.endpoint.*`; zero JSON-string `{"dsn","deviceType"}` members. Only 5 of the 33 appear in the 11-endpoint sample, so "member not in the endpoint list" (todo.md) is most likely a sampling effect (sample is 11 of 96), not evidence of foreign ids. Unverifiable offline.
- One group (006) has 15 members, consistent with a large room or an "everywhere" style group; names (Balcony, Bedroom, Corridor per todo.md) are room-like. Group names are redacted in the fixture, so I could not check which are speaker groups.
- Echo-as-endpoint: endpoint 042 has `displayCategories.primary.value = ALEXA_VOICE_ENABLED` and a `legacyIdentifiers.dmsIdentifier` with `deviceType` and `deviceSerialNumber` (`value.text`), and `serialNumber.value.text` equals the dms serial. So Echo devices are present in the endpoints list and carry their DSN and device type. This is the join key to `getDevices` (`serialNumber`, `deviceType`). Endpoint 008 (CAMERA) also has a dms identifier, and its serial placeholder `text-6` also appears in `devices[0].clusterMembers` (redaction preserves equality), a hint that it is a dms-backed device too.

## Code evidence (alexactl and alexa-remote2)

- `src/gateway/wire/echoDevices.ts:9,44`: `room: d.deviceLocationName || null`. Field never present.
- `src/gateway/wire/smartHomeEndpoints.ts:15,78`: `room: null`.
- `src/gateway/wire/groups.ts:6-9`: documents `listDeviceGroups` shape; query text at `LIST_DEVICE_GROUPS_QUERY` requests `id friendlyName memberDevices{items{id}} childDeviceGroups{id}`.
- `src/domain/groupMembers.ts:26-28`: existing assumption that "Echo devices assigned to a room" are group members, sometimes as a JSON string with `dsn` and `deviceType` (from alandtse/alexa_media_player PR #3744 per `docs/research/alexa-api-fixes.md:71`; not independently verified, and absent in the 7 recorded groups).
- `node_modules/alexa-remote2/alexa-remote.js`: no `room`, `deviceLocation`, `locations` endpoint or room-typed API. Relevant calls: `getSmarthomeGroups` at 3454 (legacy `GET /api/phoenix/group`), `getSmarthomeEntities` at 3458, `getSmarthomeDevicesV2` at ~3440 (`POST /nexus/v1/graphql`), `getHomeGroup` at 3329 (this is the Alexa Comms identities list, a contacts list, not rooms; do not use). The only "location" hit is the legacy `getSmarthomeDevices` wrapper `locationDetails.Default_Location` at 3423, a constant, not a room.

## Public sources

- FrancYescO/ha-alexa-room-sync (https://github.com/FrancYescO/ha-alexa-room-sync, cloned and read, last commits Aug to Oct 2026, one small third party project, so medium confidence): "synchronizes Home Assistant areas with Alexa rooms"; it creates a room by `createDeviceGroup(createDeviceGroupInput:{friendlyName})` and assigns endpoints with `updateDeviceGroup`. In other words an Alexa room is a plain device group, with no type argument at creation (`api.py` CREATE_GROUP_MUTATION). It reports "Alexa groups whose name does not exactly match an HA area" and says it never touches "unrelated Alexa groups such as music or functional groups", so a room is distinguished from other groups by name, not by a flag. Its list query is `listDeviceGroups { deviceGroups { id friendlyName{value{text}} memberDevices{items{id associatedUnits{id}}} childDeviceGroups{id} } }` (`api.py:47-55`). Note `memberDevices.items[].associatedUnits { id }`: a field on each member that was not in alexactl's query. Whether it is populated on a consumer account is unknown. Its `alexa_device_room_inventory` output ("all Amazon/Echo endpoints with their Alexa room memberships") confirms Echo membership is read from endpoint ids in groups. It finds Echo endpoints with `displayCategories.primary.value == ALEXA_VOICE_ENABLED` and matches by `serialNumber.value.text` == Echo DSN (`inventory.py:124-215`).
- Amazon Alexa Smart Properties Endpoints API (https://developer.amazon.com/en-US/docs/alexa/alexa-smart-properties/endpoint-api.html): "associate endpoints with specific rooms", `associatedUnits` = unit = room, Business accounts only (partner API). Same `associatedUnits` name as above, which supports that the consumer GraphQL `associatedUnits` is the same concept. It also says the endpointId may change when the association changes (matters for stale ids).
- ASP Device Group Management API (https://developer.amazon.com/en-US/docs/alexa/alexa-smart-properties/device-group-mgt-api.html): groups are "typically located in the same physical space, but this isn't a requirement"; an Alexa-enabled (Echo) endpoint can be in only one device group, smart home endpoints in several. Useful rule: an Echo's room is unique, a smart home device's may not be.
- HA community threads (https://community.home-assistant.io/t/use-same-alexa-command-to-turn-on-similar-device-s-on-depending-what-room-im-in/966120, Dec 2025; .../using-the-same-voice-commands-based-on-area/578505, 2023): users confirm that in the Alexa app "groups/rooms" are one thing and an Echo is tied to a group. Nothing about reading it by API.
- alandtse/alexa_media_player and node-red-contrib-alexa-remote2 (README and wiki read via search): no room field exposed; AMP's "Guest Room" in notify docs is an Echo name or speaker group, not an area (issue 2801, https://github.com/alandtse/alexa_media_player/issues/2801). I did not find any public implementation that reads a room from `getDevices` `deviceLocationName` on current accounts. I could not verify the original `deviceLocationName` source offline; it appears to be an old field of the legacy device list that this account no longer returns.

## Candidate sources, ranked

1. `listDeviceGroups` membership (strong). Evidence: Alexa app semantics, ha-alexa-room-sync creates and fills rooms through it, recorded data fits (names room-like, all members endpoint ids). Weakness: no type marker, so non-room groups are indistinguishable.
2. `memberDevices.items[].associatedUnits { id }` (unknown, worth a single probe). Same concept as ASP "unit = room"; might label the room explicitly or be empty on consumer accounts. Not in alexactl's query, never seen live. Needs one read-only GraphQL call to learn; an unknown field makes GraphQL return an `errors` list, which `parseGraphqlGroups` already treats as a ResponseShapeError, so add it behind a fallback.
3. `getDevices` `deviceLocationName` / `associatedUnitIds` (weak). Recorded: absent / null on all 17. Keep as a first-class override if ever non-null, cost zero.
4. GraphQL schema introspection (`__schema`, `__type(name:"...")`) (discovery tool, not a source). ha-alexa-room-sync runs `__schema { mutationType ... }` and `__type(name:"CreateDeviceGroupInput")` against the same endpoint, so introspection is evidently allowed. One read-only introspection of the `DeviceGroup` and `Endpoint` types would settle whether a group type or endpoint `location`/`room` field exists. Recommended as the very first live step.
5. `legacyAppliance.relations`, `customerPreference`, `connectedVia` (rejected). Recorded `relations` is only `IsComponentOf` parent links.
6. `getHomeGroup` / comms identities, `getSmarthomeEntities` (rejected, no evidence of room data).

## Recommendation

Call and fields (all through the existing `POST /nexus/v1/graphql`, already behind alexa-remote2 or the adapter):

1. Reuse `listDeviceGroups` (already fetched for `groups list` and inventory). Build `memberEndpointId -> group[]` from `deviceGroups[].memberDevices.items[].id`, group name from `friendlyName.value.text`. Also resolve one level of `childDeviceGroups` if non-empty (empty on all 7 recorded).
2. Smart home device: `room = name of the group containing endpoint.id` (`endpoints.items[].id`, form `amzn1.alexa.endpoint.*`; the same value `parseGraphqlGroups` stores in `memberIds`).
3. Echo device (`getDevices`): join by serial. Build `dmsSerial -> endpoint.id` from endpoints items with `legacyIdentifiers.dmsIdentifier.deviceSerialNumber.value.text` (equivalently `serialNumber.value.text`) and, as a check, `dmsIdentifier.deviceType.value.text == device.deviceType`. Then use step 2 with that endpoint id. Do the join in `normalizeInventory` (domain layer), not in the wire adapters, because it needs both lists. Fallback for Echo members stored as JSON string `{"dsn","deviceType"}` (reported by PR #3744, unseen here): parse and match on `dsn`.
4. Several groups per device: set `room` to a single name only if exactly one group contains it; otherwise keep `room = null` and expose `groups: string[]` (all containing group names) on the inventory record. Echo devices are limited to one group by Amazon rules (ASP docs), so for Echo a single group is the room, unless the account also has speaker groups (speaker groups are separate media-player entities, not necessarily in `listDeviceGroups`).
5. Room vs. functional group: with no type flag, do not guess silently. Options in order: (a) treat every group as a room candidate and call the field `room` only when the device is in exactly one group; (b) add a config list `roomGroups` / exclusion list; (c) if introspection or `associatedUnits` shows a real marker, filter on it. Prefer (a) plus (b).
6. Prefer an explicit `deviceLocationName` or non-empty `associatedUnitIds` when present (keeps current behaviour for accounts that do return them).
7. Never write: this is read-only; keep `groups update` guardrails (existing `planMemberChange` already protects non-endpoint members).

Wire query additions to test live (read-only, behind a probe, one at a time):

```graphql
query { listDeviceGroups(listDeviceGroupsInput:{}) { deviceGroups { id friendlyName{ value{ text } } memberDevices{ items{ id associatedUnits{ id } } } childDeviceGroups{ id } } } }
query { __type(name: "DeviceGroup") { fields { name type { name kind ofType { name kind } } } } }
query { __type(name: "Endpoint") { fields { name } } }
```

Type names in the introspection probes are guesses (ha-alexa-room-sync only uses `__type(name:"CreateDeviceGroupInput")`). If a name is wrong the result is `null`, harmless; `__schema { types { name } }` lists the real ones.

## Confidence

- High: no room or location field in the recorded endpoint, Echo and group payloads; alexa-remote2 8.1.1 has no room API; groups carry no type marker in the query as asked.
- Medium: Alexa rooms are plain device groups assigned by membership (ha-alexa-room-sync source, Alexa app behaviour per HA threads; one third party project, not Amazon documentation).
- Medium: Echo devices appear as `ALEXA_VOICE_ENABLED` endpoints whose serial equals the Echo DSN (recorded endpoint 042 and ha-alexa-room-sync). Join to `getDevices` serial is inferred, not observed (fixtures are redacted, serials are placeholders; `devices.json` serials `ECHO-SERIAL-n` cannot be compared with `text-10`).
- Not verified: whether `associatedUnits` is populated on consumer accounts; whether a group type exists in the schema (the query simply does not ask); whether the 28 unmatched member ids are endpoints missing from the 11-item sample (likely) or something else; whether speaker groups appear in `listDeviceGroups`; the origin of `deviceLocationName` and the PR #3744 JSON-string members (not read).

## Sources

- tests/support/fixtures/recorded/{groups,endpointsGraphql,devices}.json
- src/gateway/wire/{groups,echoDevices,smartHomeEndpoints}.ts, src/domain/groupMembers.ts:26-28, docs/todo.md:26,34,35
- node_modules/alexa-remote2/alexa-remote.js:3329,3423,3440-3470 (v8.1.1)
- https://github.com/FrancYescO/ha-alexa-room-sync (api.py:47-135, inventory.py:124-215)
- https://developer.amazon.com/en-US/docs/alexa/alexa-smart-properties/endpoint-api.html
- https://developer.amazon.com/en-US/docs/alexa/alexa-smart-properties/device-group-mgt-api.html
- https://community.home-assistant.io/t/use-same-alexa-command-to-turn-on-similar-device-s-on-depending-what-room-im-in/966120
- https://github.com/alandtse/alexa_media_player/issues/2801
