import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { createRenderer } from "../../render.js";
import * as devices from "../devices.js";

test("showDevice prints the Echo record with detail fields and group membership, read-only", async () => {
  const echo = {
    kind: "echo",
    id: "S1",
    name: "Kitchen Echo",
    type: "ECHO",
    reachability: "online",
    room: null,
    echo: {
      softwareVersion: "1234",
      macAddress: "AA:BB:CC:DD:EE:FF",
      deviceType: "A3S5BH2HU6VAYF",
      deviceTypeFriendlyName: undefined,
      capabilities: ["AUDIO_PLAYER", "MICROPHONE"],
      clusterMembers: [],
      parentClusters: [],
    },
  };
  const gateway = createFakeGateway({
    listDevices: () => [echo],
    listGroups: () => [
      { id: "g1", name: "Kitchen", memberIds: ["S1"], source: "graphql" },
      { id: "g2", name: "Other", memberIds: ["x"], source: "graphql" },
    ],
  });
  const out: string[] = [];
  const result = await devices.showDevice(
    { gateway, render: createRenderer({ json: false, write: (t) => void out.push(t) }) },
    "kitchen echo",
  );
  expect(gateway.calls.map(([op]) => op).sort()).toEqual(["listDevices", "listGroups"]);
  expect(result.groups).toEqual([{ id: "g1", name: "Kitchen" }]);
  const text = out.join("");
  expect(text).toMatch(/device type code\s+A3S5BH2HU6VAYF/);
  expect(text).toMatch(/software version\s+1234/);
  expect(text).toMatch(/mac address\s+AA:BB:CC:DD:EE:FF/);
  expect(text).toMatch(/capabilities\s+AUDIO_PLAYER, MICROPHONE/);
  expect(text).toMatch(/groups\s+Kitchen \(g1\)/);

  const json: string[] = [];
  await devices.showDevice(
    { gateway, render: createRenderer({ json: true, write: (t) => void json.push(t) }) },
    "S1",
  );
  expect(JSON.parse(json.join("")).device.echo.deviceType).toBe("A3S5BH2HU6VAYF");
});

test("showDevice prints smart home details", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [
      {
        kind: "smarthome",
        id: "amzn1.alexa.endpoint.1",
        name: "Lamp",
        type: "LIGHT",
        reachability: "online",
        room: null,
        smarthome: {
          endpointId: "amzn1.alexa.endpoint.1",
          applianceId: "SKILL_a",
          manufacturerName: "Acme",
          modelName: "M1",
          connectedVia: undefined,
          enablement: "ENABLED",
          dmsBacked: false,
        },
      },
    ],
    listGroups: () => [],
  });
  const out: string[] = [];
  await devices.showDevice(
    { gateway, render: createRenderer({ json: false, write: (t) => void out.push(t) }) },
    "Lamp",
  );
  expect(out.join("")).toMatch(/manufacturer\s+Acme/);
  expect(out.join("")).toMatch(/appliance id\s+SKILL_a/);
});

const lamp = (id: string, applianceId: string) => ({
  kind: "smarthome",
  id,
  name: "Lamp",
  type: "LIGHT",
  reachability: "unknown",
  room: null,
  smarthome: { endpointId: id, applianceId, dmsBacked: false },
});

test("renameDevice and deleteDevice on a smart home device call the matching gateway operations", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [lamp("amzn1.alexa.endpoint.a1", "SKILL_a1")],
  });
  const ctx = { gateway, render: createRenderer({ json: true, write: () => undefined }) };
  await devices.renameDevice(ctx, "S1", "Living Room");
  await devices.deleteDevice(ctx, "amzn1.alexa.endpoint.a1");
  expect(gateway.calls).toEqual([
    ["renameDevice", ["S1", "Living Room"]],
    ["listDevices", []],
    ["forgetEndpoint", ["amzn1.alexa.endpoint.a1"]],
  ]);
});

test("deleteDevice takes the endpoint id shown by inventory, never the applianceId", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [lamp("amzn1.alexa.endpoint.a1", "SKILL_a1")],
  });
  const ctx = { gateway, render: createRenderer({ json: true, write: () => undefined }) };
  await expect(devices.deleteDevice(ctx, "SKILL_a1")).rejects.toThrow(
    /applianceId.*amzn1\.alexa\.endpoint\.a1/,
  );
  await expect(devices.deleteDevice(ctx, "unknown")).rejects.toThrow(/nothing deleted/);
  expect(gateway.calls.map(([op]) => op)).not.toContain("forgetEndpoint");
});

const echoRecord = (id: string, name: string, deviceType = "A3S5BH2HU6VAYF") => ({
  kind: "echo",
  id,
  name,
  type: "ECHO",
  reachability: "online",
  room: null,
  echo: {
    softwareVersion: undefined,
    macAddress: undefined,
    deviceType,
    deviceTypeFriendlyName: undefined,
    capabilities: [],
    clusterMembers: [],
    parentClusters: [],
  },
});

test("deleteDevice deregisters an Echo device by serial with the type code of its record, found by name", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [echoRecord("S1", "Old Dot"), lamp("amzn1.alexa.endpoint.a1", "SKILL_a1")],
  });
  const out: string[] = [];
  await devices.deleteDevice(
    { gateway, render: createRenderer({ json: true, write: (t) => void out.push(t) }) },
    "old dot",
  );
  expect(gateway.calls).toEqual([
    ["listDevices", []],
    ["deregisterDevice", ["S1", "A3S5BH2HU6VAYF"]],
  ]);
  expect(JSON.parse(out.join(""))).toMatchObject({ applied: true, deviceId: "S1", kind: "echo" });
});

test("deleteDevice refuses an ambiguous name and lists every candidate", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [echoRecord("S1", "Lamp"), lamp("amzn1.alexa.endpoint.a1", "SKILL_a1")],
  });
  const ctx = { gateway, render: createRenderer({ json: true, write: () => undefined }) };
  const err = (await devices.deleteDevice(ctx, "lamp").catch((e: unknown) => e)) as Error;
  expect(err.message).toMatch(/2 devices are named "lamp"/);
  expect(err.message).toContain("S1  (Echo)");
  expect(err.message).toContain("amzn1.alexa.endpoint.a1  (smart home)");
  expect(gateway.calls.map(([op]) => op)).toEqual(["listDevices"]);
});

test("deleteDevice refuses an Echo record without a type code and an Amazon registered endpoint", async () => {
  const dms = lamp("amzn1.alexa.endpoint.d1", "AAA_d1");
  dms.smarthome.dmsBacked = true;
  const gateway = createFakeGateway({
    listDevices: () => [echoRecord("S1", "Dot", ""), dms],
  });
  const ctx = { gateway, render: createRenderer({ json: true, write: () => undefined }) };
  await expect(devices.deleteDevice(ctx, "S1")).rejects.toThrow(/no device type code/);
  await expect(devices.deleteDevice(ctx, "amzn1.alexa.endpoint.d1")).rejects.toThrow(
    /registered by Amazon itself/,
  );
  expect(gateway.calls.map(([op]) => op)).toEqual(["listDevices", "listDevices"]);
});

test("listDevices prints the device tables without groups and never lists groups", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [echoRecord("S1", "Dot"), lamp("amzn1.alexa.endpoint.a1", "SKILL_a1")],
  });
  const out: string[] = [];
  const result = await devices.listDevices({
    gateway,
    render: createRenderer({ json: false, write: (t) => void out.push(t) }),
  });
  expect(Object.keys(result)).toEqual(["echoDevices", "smarthomeDevices"]);
  expect(out.join("")).toContain("Echo devices: 1");
  expect(out.join("")).toContain("Smart home devices: 1");
  expect(out.join("")).not.toContain("Groups");
  expect(gateway.calls.map(([op]) => op)).toEqual(["listDevices"]);
});
