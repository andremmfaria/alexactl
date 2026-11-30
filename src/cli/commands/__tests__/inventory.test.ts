import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { createRenderer } from "../../render.js";
import * as inventory from "../inventory.js";

test("listInventory splits echo and smart home devices and counts group members", async () => {
  const out: string[] = [];
  const gateway = createFakeGateway({
    listDevices: () => [
      { kind: "echo", id: "S1", name: "Echo", type: "ECHO", reachability: "online", room: null },
      {
        kind: "smarthome",
        id: "a1",
        name: "Lamp",
        type: "LIGHT",
        reachability: "offline",
        room: "Hall",
      },
    ],
    listGroups: () => [{ id: "g1", name: "Kitchen", memberIds: ["a1", "a2"], source: "graphql" }],
  });
  const result = await inventory.listInventory({
    gateway,
    render: createRenderer({ json: false, write: (t) => void out.push(t) }),
  });
  expect(result.echoDevices).toHaveLength(1);
  expect(result.smarthomeDevices[0]!.id).toBe("a1");
  expect(result.groups).toEqual([{ id: "g1", name: "Kitchen", members: 2 }]);
  const text = out.join("");
  expect(text).toContain("Echo devices: 1");
  expect(text).toMatch(/id\s+name\s+type\s+manufacturer\s+model\s+status\s+room/);
  expect(text).toMatch(/a1\s+Lamp\s+LIGHT\s+-\s+-\s+offline\s+Hall/);
  expect(text).toMatch(/id\s+name\s+members\s+g1\s+Kitchen\s+2/);
});

test("listInventory labels Alexa app devices in the table and flags them in JSON", async () => {
  const echo = (id: string, type: string, name: string) => ({
    kind: "echo" as const,
    id,
    name,
    type,
    reachability: "online" as const,
    room: null,
  });
  const gateway = createFakeGateway({
    listDevices: () => [echo("S1", "ECHO", "Kitchen"), echo("S2", "VOX", "This Device")],
    listGroups: () => [],
  });
  const out: string[] = [];
  const result = await inventory.listInventory({
    gateway,
    render: createRenderer({ json: false, write: (t) => void out.push(t) }),
  });
  expect(out.join("")).toMatch(/S2\s+This Device\s+VOX \(Alexa app\)/);
  expect(out.join("")).toMatch(/S1\s+Kitchen\s+ECHO\s/);
  expect(result.echoDevices.map((d) => [d.id, d.type, d.appDevice])).toEqual([
    ["S1", "ECHO", false],
    ["S2", "VOX", true],
  ]);
});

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
  const result = await inventory.showDevice(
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
  await inventory.showDevice(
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
  await inventory.showDevice(
    { gateway, render: createRenderer({ json: false, write: (t) => void out.push(t) }) },
    "Lamp",
  );
  expect(out.join("")).toMatch(/manufacturer\s+Acme/);
  expect(out.join("")).toMatch(/appliance id\s+SKILL_a/);
});

test("staleReport only reads, prints a heuristic report, and supports JSON", async () => {
  const out: string[] = [];
  const dup = (id: string) => ({
    kind: "smarthome",
    id,
    name: "Lamp",
    type: "LIGHT",
    reachability: "offline",
    room: null,
    smarthome: { endpointId: id, enablement: "ENABLED", dmsBacked: false, manufacturerName: "A" },
  });
  const gateway = createFakeGateway({ listDevices: () => [dup("a"), dup("b")] });
  const report = await inventory.staleReport({
    gateway,
    render: createRenderer({ json: false, write: (t) => void out.push(t) }),
  });
  expect(gateway.calls.map(([op]) => op)).toEqual(["listDevices"]);
  expect(report.findings[0]!.confidence).toBe("likely");
  expect(out.join("")).toMatch(/confidence\s+id\s+name\s+source/);
  expect(out.join("")).toMatch(/likely\s+a\s+Lamp/);
  expect(out.join("")).toContain("nothing here is a deletion list");

  const json: string[] = [];
  await inventory.staleReport({
    gateway,
    render: createRenderer({ json: true, write: (t) => void json.push(t) }),
  });
  expect(JSON.parse(json.join("")).findings).toHaveLength(2);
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

test("renameDevice and deleteSmarthomeDevice call the matching gateway operations", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [lamp("amzn1.alexa.endpoint.a1", "SKILL_a1")],
  });
  const ctx = { gateway, render: createRenderer({ json: true, write: () => undefined }) };
  await inventory.renameDevice(ctx, "S1", "Living Room");
  await inventory.deleteSmarthomeDevice(ctx, "amzn1.alexa.endpoint.a1");
  expect(gateway.calls).toEqual([
    ["renameDevice", ["S1", "Living Room"]],
    ["listDevices", []],
    ["forgetEndpoint", ["amzn1.alexa.endpoint.a1"]],
  ]);
});

test("deleteSmarthomeDevice takes the endpoint id shown by inventory, never the applianceId", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [lamp("amzn1.alexa.endpoint.a1", "SKILL_a1")],
  });
  const ctx = { gateway, render: createRenderer({ json: true, write: () => undefined }) };
  await expect(inventory.deleteSmarthomeDevice(ctx, "SKILL_a1")).rejects.toThrow(
    /applianceId.*amzn1\.alexa\.endpoint\.a1/,
  );
  await expect(inventory.deleteSmarthomeDevice(ctx, "unknown")).rejects.toThrow(/nothing deleted/);
  expect(gateway.calls.map(([op]) => op)).not.toContain("forgetEndpoint");
});
