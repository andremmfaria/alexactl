import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { createRenderer } from "../../render.js";
import * as inventory from "../inventory.js";

test("listInventory splits echo and smart home devices and counts group members", async () => {
  const out: string[] = [];
  const gateway = createFakeGateway({
    listDevices: () => [
      { kind: "echo", id: "S1", name: "Echo", type: "ECHO", reachability: "online", groups: [] },
      {
        kind: "smarthome",
        id: "a1",
        name: "Lamp",
        type: "LIGHT",
        reachability: "offline",
        groups: [],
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
  expect(text).toMatch(/id\s+name\s+type\s+manufacturer\s+model\s+status\s+groups/);
  expect(text).toMatch(/S1\s+Echo\s+ECHO\s+online\s+-/);
  expect(text).toMatch(/a1\s+Lamp\s+LIGHT\s+-\s+-\s+offline\s+Kitchen/);
  expect(result.smarthomeDevices[0]!.groups).toEqual(["Kitchen"]);
  expect(text).toMatch(/id\s+name\s+members\s+g1\s+Kitchen\s+2/);
});

test("listInventory labels Alexa app devices in the table and flags them in JSON", async () => {
  const echo = (id: string, type: string, name: string) => ({
    kind: "echo" as const,
    id,
    name,
    type,
    reachability: "online" as const,
    groups: [],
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

test("staleReport only reads, prints a heuristic report, and supports JSON", async () => {
  const out: string[] = [];
  const dup = (id: string) => ({
    kind: "smarthome",
    id,
    name: "Lamp",
    type: "LIGHT",
    reachability: "offline",
    groups: [],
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
