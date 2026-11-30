import { expect, test } from "@jest/globals";
import { ResponseShapeError } from "../../../utils/errors.js";
import { echoDevicesFixture } from "../__fixtures__/echoDevices.js";
import { endpointsRecordedFixture, endpointsV2Fixture } from "../__fixtures__/endpoints.js";
import { readFixture } from "../__fixtures__/recorded.js";
import { graphqlGroupsFixture, legacyGroupsFixture } from "../__fixtures__/groups.js";
import { routinesFixture } from "../__fixtures__/routines.js";
import { parseEchoDevices } from "../echoDevices.js";
import { parseGraphqlGroups, parseLegacyGroups } from "../groups.js";
import { routineFromRead } from "../routineConvert.js";
import { parseRoutines } from "../routines.js";
import { parseEndpoints } from "../smartHomeEndpoints.js";

test("scenario endpoints map to smart home devices keyed by endpoint id", () => {
  const devices = parseEndpoints(endpointsV2Fixture, "getSmarthomeDevicesV2");
  expect(devices).toHaveLength(3);
  expect(devices[0]).toEqual({
    kind: "smarthome",
    id: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001",
    name: "Desk Lamp",
    type: "LIGHT",
    reachability: "online",
    groups: [],
    smarthome: {
      endpointId: "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001",
      applianceId: "SKILL_applianceId-scenario-1",
      manufacturerName: "Home Assistant",
      connectedVia: undefined,
      enablement: "ENABLED",
      modelName: "text-8",
      dmsBacked: false,
    },
  });
});

test("recorded real endpoints (one account's sample) all parse and map", () => {
  const devices = parseEndpoints(endpointsRecordedFixture, "getSmarthomeDevicesV2");
  expect(devices).toHaveLength(11);
  expect(new Set(devices.map((d) => d.id)).size).toBe(11);
  expect(devices.every((d) => d.kind === "smarthome" && d.reachability === "online")).toBe(true);
  expect(devices.every((d) => d.groups.length === 0)).toBe(true);
  // The two dms backed endpoints carry the Echo identity used to join Echo devices to endpoints.
  expect(
    devices.filter((d) => d.smarthome?.dmsSerialNumber && d.smarthome.dmsDeviceType),
  ).toHaveLength(2);
  expect(devices.map((d) => d.type)).toEqual(
    expect.arrayContaining(["LIGHT", "THERMOSTAT", "SPEAKER", "CAMERA", "ALEXA_VOICE_ENABLED"]),
  );
  // manufacturer and model are { value: { text } } objects on the wire, not strings.
  const withMfr = devices.filter((d) => d.smarthome?.manufacturerName);
  expect(withMfr).toHaveLength(11);
  expect(devices.filter((d) => d.smarthome?.dmsBacked)).toHaveLength(2);
  expect(devices.filter((d) => d.smarthome?.connectedVia)).toHaveLength(1);
  // The thermostat sample has model null and no modelName: the mapping leaves it unset.
  expect(devices.some((d) => d.smarthome?.modelName === undefined)).toBe(true);
});

test("reachability comes from applianceNetworkState and is never defaulted to online", () => {
  const withState = (reachability: unknown) => ({
    id: "e",
    legacyAppliance: { applianceNetworkState: { reachability } },
  });
  expect(parseEndpoints([withState("REACHABLE")], "x")[0]!.reachability).toBe("online");
  expect(parseEndpoints([withState("UNREACHABLE")], "x")[0]!.reachability).toBe("offline");
  expect(parseEndpoints([withState("SOMETHING_NEW")], "x")[0]!.reachability).toBe("unknown");
  expect(parseEndpoints([withState(null)], "x")[0]!.reachability).toBe("unknown");
  expect(parseEndpoints([{ id: "e" }], "x")[0]!.reachability).toBe("unknown");
  // The old guess (a top level reachability object) is not part of the query and is ignored.
  expect(
    parseEndpoints([{ id: "e", reachability: { reachable: true } }], "x")[0]!.reachability,
  ).toBe("unknown");
  const scenario = parseEndpoints(endpointsV2Fixture, "getSmarthomeDevicesV2");
  expect(scenario.map((d) => d.reachability)).toEqual(["online", "online", "offline"]);
});

test("dms-backed (Echo class) endpoints are flagged", () => {
  const devices = parseEndpoints(endpointsV2Fixture, "getSmarthomeDevicesV2");
  expect(devices.map((d) => d.smarthome?.dmsBacked)).toEqual([false, false, true]);
});

test("the old plain-string manufacturer and model guess is a ResponseShapeError naming the field", () => {
  const guessed = [{ id: "e", manufacturer: "Home Assistant", model: "light" }];
  expect(() => parseEndpoints(guessed, "getSmarthomeDevicesV2")).toThrow(
    /0\.manufacturer: .*expected object/,
  );
});

test("a shape failure reports key names and kinds, never values", () => {
  const nested = { locationDetails: { Default_Location: { amazonBridgeDetails: {} } } };
  let message = "";
  try {
    parseEndpoints(nested, "getSmarthomeDevicesV2");
  } catch (err) {
    message = (err as Error).message;
  }
  expect(message).toContain("received object {locationDetails:object}");
  const secretish = [{ id: "e", friendlyName: 42, extra: "super-secret-value" }];
  try {
    parseEndpoints(secretish, "getSmarthomeDevicesV2");
  } catch (err) {
    message = (err as Error).message;
  }
  expect(message).toContain("array(1) first item {id:string,friendlyName:number,extra:string}");
  expect(message).toContain("0.friendlyName");
  expect(message).not.toContain("super-secret-value");
});

test("a nested (legacy getSmarthomeDevices) object is a ResponseShapeError, not an empty list", () => {
  const nested = { locationDetails: { Default_Location: { amazonBridgeDetails: {} } } };
  expect(() => parseEndpoints(nested, "getSmarthomeDevicesV2")).toThrow(ResponseShapeError);
  expect(() => parseEndpoints([{ friendlyName: "no id" }], "x")).toThrow(ResponseShapeError);
});

test("echo devices map reachability tri-state from the optional online flag", () => {
  const devices = parseEchoDevices(echoDevicesFixture, "getDevices");
  expect(devices.map((d) => [d.id, d.reachability, d.groups])).toEqual([
    ["G000FAKE1", "online", []],
    ["G000FAKE2", "offline", []],
    ["G000FAKE3", "unknown", []],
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

// ---- recorded real responses (redacted, one account's sample) ----

test("recorded groups: all 7 parse with graphql source and members", () => {
  const groups = parseGraphqlGroups(readFixture("recorded/groups.json"), "listDeviceGroups");
  expect(groups).toHaveLength(7);
  expect(groups.map((g) => g.memberIds.length)).toEqual([1, 4, 3, 4, 2, 15, 4]);
  expect(groups.every((g) => g.source === "graphql" && g.name?.startsWith("group-"))).toBe(true);
  // Every member id on this account was an endpoint id; none was an Echo serial string.
  expect(
    groups.flatMap((g) => g.memberIds).every((id) => id.startsWith("amzn1.alexa.endpoint.")),
  ).toBe(true);
});

test("recorded routines: all 12 parse, ids and names are present, status is ENABLED or DISABLED", () => {
  const routines = parseRoutines(readFixture("recorded/routines.json"), "getAutomationRoutines");
  expect(routines).toHaveLength(12);
  expect(routines.every((r) => r.id && r.name)).toBe(true);
  expect(new Set(routines.map((r) => r.status))).toEqual(new Set(["ENABLED", "DISABLED"]));
});

test("recorded routines: all 12 convert to the portable shape", () => {
  const results = (readFixture("recorded/routines.json") as unknown[]).map(routineFromRead);
  expect(results.map((r) => (r.ok ? "ok" : r.reason))).toEqual(Array(12).fill("ok"));
});

test("recorded echo devices: all 17 parse, groups start empty, online flag maps to reachability", () => {
  const devices = parseEchoDevices(readFixture("recorded/devices.json"), "getDevices");
  expect(devices).toHaveLength(17);
  expect(devices.every((d) => d.groups.length === 0)).toBe(true);
  expect(devices.filter((d) => d.reachability === "online")).toHaveLength(9);
  expect(devices.filter((d) => d.reachability === "offline")).toHaveLength(8);
});

test("recorded echo devices keep software version, device type code, capabilities and clusters", () => {
  const devices = parseEchoDevices(readFixture("recorded/devices.json"), "getDevices");
  const first = devices[0]!;
  expect(first.echo).toMatchObject({
    deviceType: "A3C9PE6TNYLTCH",
    softwareVersion: "version-2",
    macAddress: undefined,
  });
  expect(first.echo?.capabilities).toContain("AUDIO_PLAYER");
  expect(first.echo?.clusterMembers).toHaveLength(4);
  expect(devices.every((d) => d.echo?.deviceType)).toBe(true);
});

test("echo detail fields are tolerant: absent, null or wrongly typed values never fail the parse", () => {
  const devices = parseEchoDevices(
    {
      devices: [
        { serialNumber: "S1", accountName: "A", deviceFamily: "ECHO" },
        {
          serialNumber: "S2",
          deviceFamily: "ECHO",
          capabilities: "nope",
          macAddress: 5,
          softwareVersion: null,
        },
      ],
    },
    "getDevices",
  );
  expect(devices.map((d) => d.echo)).toEqual([
    {
      softwareVersion: undefined,
      macAddress: undefined,
      deviceType: undefined,
      deviceTypeFriendlyName: undefined,
      capabilities: [],
      clusterMembers: [],
      parentClusters: [],
    },
    {
      softwareVersion: undefined,
      macAddress: undefined,
      deviceType: undefined,
      deviceTypeFriendlyName: undefined,
      capabilities: [],
      clusterMembers: [],
      parentClusters: [],
    },
  ]);
});
