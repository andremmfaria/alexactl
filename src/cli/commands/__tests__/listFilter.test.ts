import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { UsageError } from "../../../utils/errors.js";
import { createRenderer } from "../../render.js";
import * as devices from "../devices.js";
import * as groups from "../groups.js";
import * as inventory from "../inventory.js";
import * as routines from "../routines.js";

const echo = (id: string, name: string, type: string) => ({
  kind: "echo",
  id,
  name,
  type,
  reachability: "online",
  groups: [],
});
const lamp = (n: number, name: string, type: string) => ({
  kind: "smarthome",
  id: `amzn1.alexa.endpoint.${n}`,
  name,
  type,
  reachability: "offline",
  groups: [],
  smarthome: {
    endpointId: `amzn1.alexa.endpoint.${n}`,
    applianceId: `SKILL_${n}`,
    manufacturerName: "Acme",
    modelName: "M1",
    connectedVia: undefined,
    enablement: "ENABLED",
    dmsBacked: false,
  },
});

const gateway = () =>
  createFakeGateway({
    listDevices: () => [
      echo("S1", "Kitchen Echo", "ECHO"),
      echo("S2", "Tablet", "TABLET"),
      lamp(1, "Desk Lamp", "LIGHT"),
      lamp(2, "Hall TV", "TV"),
    ],
    listGroups: () => [
      { id: "g1", name: "Office", memberIds: ["amzn1.alexa.endpoint.1", "S2"], source: "graphql" },
      { id: "g2", name: "Kitchen", memberIds: ["S1"], source: "graphql" },
    ],
    listRoutines: () => [
      { id: "r1", name: "Good morning", status: "ENABLED", raw: {} },
      { id: "r2", name: null, status: "DISABLED", raw: {} },
    ],
  });
const json = () => {
  const out: string[] = [];
  return { out, render: createRenderer({ json: true, write: (t) => void out.push(t) }) };
};

test("devices list applies the filter, with the example expression", async () => {
  const g = gateway();
  const { out, render } = json();
  await devices.listDevices({ gateway: g, render }, "type:{'^T.*'}|amzn1.alexa.endpoint.1");
  const result = JSON.parse(out.join(""));
  expect(result.echoDevices.map((d: { id: string }) => d.id)).toEqual(["S2"]);
  expect(result.smarthomeDevices.map((d: { id: string }) => d.id)).toEqual([
    "amzn1.alexa.endpoint.1",
    "amzn1.alexa.endpoint.2",
  ]);
  // The groups are read once for the groups column, whatever the expression looks at.
  expect(g.calls.map(([op]) => op).sort()).toEqual(["listDevices", "listGroups"]);
});

test("devices list applies a group filter on the groups it read", async () => {
  const g = gateway();
  const { out, render } = json();
  await devices.listDevices({ gateway: g, render }, "groups:office");
  const result = JSON.parse(out.join(""));
  expect(result.echoDevices.map((d: { id: string }) => d.id)).toEqual(["S2"]);
  expect(result.smarthomeDevices.map((d: { id: string }) => d.id)).toEqual([
    "amzn1.alexa.endpoint.1",
  ]);
  expect(g.calls.map(([op]) => op).sort()).toEqual(["listDevices", "listGroups"]);
});

test("inventory filters devices and groups together", async () => {
  const { render } = json();
  const result = await inventory.listInventory({ gateway: gateway(), render }, "kitchen");
  expect(result.echoDevices.map((d) => d.id)).toEqual(["S1"]);
  expect(result.smarthomeDevices).toEqual([]);
  expect(result.groups).toEqual([{ id: "g2", name: "Kitchen", members: 1 }]);
  const groupsOnly = await inventory.listInventory(
    { gateway: gateway(), render },
    "kind:group&name:kitchen",
  );
  expect(groupsOnly.groups).toEqual([{ id: "g2", name: "Kitchen", members: 1 }]);
  expect(groupsOnly.echoDevices).toEqual([]);
});

test("inventory without a filter is unchanged", async () => {
  const { render } = json();
  const result = await inventory.listInventory({ gateway: gateway(), render });
  expect(result.echoDevices).toHaveLength(2);
  expect(result.smarthomeDevices).toHaveLength(2);
  expect(result.groups).toHaveLength(2);
});

test("groups list and routines list apply the filter", async () => {
  const { render } = json();
  const g = await groups.listGroups({ gateway: gateway(), render }, "groups:{^off}|id:g2&name:zzz");
  expect(g.map((x) => x.id)).toEqual(["g1"]);
  const r = await routines.listRoutines({ gateway: gateway(), render }, "status:disabled");
  expect(r.map((x) => x.id)).toEqual(["r2"]);
  const byName = await routines.listRoutines({ gateway: gateway(), render }, "morning");
  expect(byName.map((x) => x.id)).toEqual(["r1"]);
});

test("a bad filter is a UsageError and nothing is read", async () => {
  const g = gateway();
  const { render } = json();
  await expect(devices.listDevices({ gateway: g, render }, "nope:x")).rejects.toBeInstanceOf(
    UsageError,
  );
  await expect(inventory.listInventory({ gateway: g, render }, "name:{[}")).rejects.toThrow(
    /not a valid regular expression/,
  );
  await expect(groups.listGroups({ gateway: g, render }, "a|")).rejects.toBeInstanceOf(UsageError);
  await expect(routines.listRoutines({ gateway: g, render }, "")).rejects.toBeInstanceOf(
    UsageError,
  );
  expect(g.calls).toEqual([]);
});
