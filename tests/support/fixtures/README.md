# E2E fixtures

Two kinds of file live here.

`recorded/` holds redacted recordings of read responses from one real amazon.co.uk account (alexa-remote2 8.1.1, recorded 2026-11-30): `endpointsGraphql.json` (11 of 96 endpoints from getSmarthomeDevicesV2, chosen to cover every variant), `groups.json` (all 7 groups), `routines.json` (all 12 routines) and `devices.json` (all 17 Echo devices from getDevices). Ids, names, serials, entity ids, utterances and other free text are stable placeholders (`device-1`, `group-3`, `amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000004`). Key names, nesting, types, array lengths and enum-like values (statuses, device categories, manufacturers, capability and node types) are as received. They are one account's sample: other accounts can have other categories, other `reachability` values or extra keys. The e2e mock serves them when `ALEXACTL_E2E_FIXTURES=recorded` is set, and the unit tests read them through `src/gateway/wire/__fixtures__/recorded.ts`.

The files directly in this folder are scenarios the tests depend on (renamable Echo devices, a duplicate smart home name, routines that do and do not convert). They are hand-written and stay UNVERIFIED, except that `endpointsGraphql.json` and `groups.json` now follow the recorded wire shape (see their `_note`). Names, ids and counts in them are made up.

Never add a cookie, token, csrf value, serial or real name to any file here; redact before saving.
