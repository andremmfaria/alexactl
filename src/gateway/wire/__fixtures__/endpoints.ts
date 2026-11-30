import { endpointItems } from "./recorded.js";

// Real shape, from one account: 11 of 96 endpoints recorded from alexa-remote2 8.1.1
// getSmarthomeDevicesV2 on amazon.co.uk and redacted (ids, names and free text are placeholders;
// key names, nesting, types and enum-like values are real). Covers every device category,
// manufacturer, dms-backed, null-model and non-empty connectedVia variant that account had.
export const endpointsRecordedFixture: unknown[] = endpointItems("recorded/endpointsGraphql.json");

// Scenario in the same real shape (tests/support/fixtures/endpointsGraphql.json): a duplicate name,
// a DISABLED_BY_CUSTOMER twin and one UNREACHABLE dms-backed endpoint. The sampled account had
// none of those, so these three items are edited copies of recorded ones, not a recording.
export const endpointsV2Fixture: unknown[] = endpointItems("endpointsGraphql.json");
