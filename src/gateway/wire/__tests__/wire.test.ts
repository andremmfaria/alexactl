import { expect, test } from "@jest/globals";
import { ResponseShapeError } from "../../../utils/errors.js";
import { echoDevicesFixture } from "../__fixtures__/echoDevices.js";
import { endpointsV2Fixture } from "../__fixtures__/endpoints.js";
import { graphqlGroupsFixture, legacyGroupsFixture } from "../__fixtures__/groups.js";
import { routinesFixture } from "../__fixtures__/routines.js";
import { parseEchoDevices } from "../echoDevices.js";
import { parseGraphqlGroups, parseLegacyGroups } from "../groups.js";
import { parseRoutines } from "../routines.js";
import { parseEndpoints } from "../smartHomeEndpoints.js";

test("endpoints map to smart home devices keyed by endpoint id", () => {
  const devices = parseEndpoints(endpointsV2Fixture, "getSmarthomeDevicesV2");
  expect(devices).toHaveLength(3);
  expect(devices[0]).toEqual({
    kind: "smarthome",
    id: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001",
    name: "Desk Lamp",
    type: "LIGHT",
    reachability: "unknown",
    room: null,
    smarthome: {
      endpointId: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001",
      applianceId: "SKILL_ZmFrZQ==_light#desk",
      manufacturerName: "Home Assistant",
      connectedVia: undefined,
      enablement: "ENABLED",
      modelName: "light",
      dmsBacked: false,
    },
  });
});

test("reachability is never defaulted to online", () => {
  const devices = parseEndpoints(endpointsV2Fixture, "getSmarthomeDevicesV2");
  expect(devices.map((d) => d.reachability)).toEqual(["unknown", "unknown", "offline"]);
  const online = parseEndpoints([{ id: "e", reachability: { reachable: true } }], "x");
  expect(online[0]!.reachability).toBe("online");
  expect(parseEndpoints([{ id: "e", reachability: {} }], "x")[0]!.reachability).toBe("unknown");
});

test("dms-backed (Echo class) endpoints are flagged", () => {
  const devices = parseEndpoints(endpointsV2Fixture, "getSmarthomeDevicesV2");
  expect(devices.map((d) => d.smarthome?.dmsBacked)).toEqual([false, false, true]);
});

test("a nested (legacy getSmarthomeDevices) object is a ResponseShapeError, not an empty list", () => {
  const nested = { locationDetails: { Default_Location: { amazonBridgeDetails: {} } } };
  expect(() => parseEndpoints(nested, "getSmarthomeDevicesV2")).toThrow(ResponseShapeError);
  expect(() => parseEndpoints([{ friendlyName: "no id" }], "x")).toThrow(ResponseShapeError);
});

test("echo devices map reachability tri-state from the optional online flag", () => {
  const devices = parseEchoDevices(echoDevicesFixture, "getDevices");
  expect(devices.map((d) => [d.id, d.reachability, d.room])).toEqual([
    ["G000FAKE1", "online", "Kitchen"],
    ["G000FAKE2", "offline", null],
    ["G000FAKE3", "unknown", null],
  ]);
  expect(() => parseEchoDevices({ devices: "nope" }, "getDevices")).toThrow(ResponseShapeError);
});

test("graphql groups map members and names and keep Echo string members verbatim", () => {
  const groups = parseGraphqlGroups(graphqlGroupsFixture, "listDeviceGroups");
  expect(groups[0]).toEqual({
    id: "amzn1.alexa.group.00000000-0000-0000-0000-00000000000a",
    name: "Office",
    memberIds: [
      "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001",
      '{"dsn":"G000","deviceType":"A0000"}',
    ],
    source: "graphql",
  });
  expect(groups[1]).toMatchObject({ name: undefined, memberIds: [] });
});

test("a graphql groups response with an errors list is a ResponseShapeError", () => {
  const withErrors = {
    errors: [{ message: "boom" }],
    data: { listDeviceGroups: { deviceGroups: [] } },
  };
  expect(() => parseGraphqlGroups(withErrors, "listDeviceGroups")).toThrow(/errors list/);
  expect(() => parseGraphqlGroups({ data: null }, "listDeviceGroups")).toThrow(ResponseShapeError);
});

test("legacy groups are tagged phoenix-legacy", () => {
  expect(parseLegacyGroups(legacyGroupsFixture, "getSmarthomeGroups")).toEqual([
    { id: "g1", name: "Kitchen", memberIds: ["a1", "a2"], source: "phoenix-legacy" },
  ]);
  expect(() => parseLegacyGroups([{ name: "no id" }], "x")).toThrow(ResponseShapeError);
});

test("routines keep the raw object and fall back to the sequence name", () => {
  const routines = parseRoutines(routinesFixture, "getAutomationRoutines");
  expect(routines.map((r) => [r.id, r.name, r.status])).toEqual([
    ["amzn1.alexa.automation.1", "Good Morning", "ENABLED"],
    ["amzn1.alexa.automation.2", "Bedtime", "DISABLED"],
  ]);
  expect(routines[0]!.raw).toBe((routinesFixture as unknown[])[0]);
  expect(() => parseRoutines({}, "x")).toThrow(ResponseShapeError);
});
