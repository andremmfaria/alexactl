import { expect, test } from "@jest/globals";
import type { Device, Group } from "../../utils/types.js";
import { attachGroups } from "../deviceGroups.js";

const E = (n: number) => `amzn1.alexa.endpoint.${n}`;
const lamp = (n: number, extra: Partial<NonNullable<Device["smarthome"]>> = {}): Device => ({
  kind: "smarthome",
  id: E(n),
  name: `Lamp ${n}`,
  type: "LIGHT",
  reachability: "online",
  groups: [],
  smarthome: { endpointId: E(n), applianceId: undefined, dmsBacked: false, ...extra } as never,
});
const echo = (serial: string, deviceType: string | undefined): Device => ({
  kind: "echo",
  id: serial,
  name: serial,
  type: "ECHO",
  reachability: "online",
  groups: [],
  echo: { deviceType } as never,
});
const group = (id: string, name: string | undefined, memberIds: string[]): Group => ({
  id,
  name,
  memberIds,
  source: "graphql",
});

const groupsOf = (devices: Device[], groups: Group[]) =>
  Object.fromEntries(attachGroups(devices, groups).map((d) => [d.id, d.groups]));

test("a smart home device gets every group that lists its endpoint id, deduped and sorted", () => {
  const result = groupsOf(
    [lamp(1), lamp(2), lamp(3)],
    [
      group("g1", "Office", [E(1), E(2)]),
      group("g2", "Bedroom", [E(1)]),
      group("g3", "Office", [E(1)]),
      group("g4", undefined, [E(2)]),
    ],
  );
  expect(result[E(1)]).toEqual(["Bedroom", "Office"]);
  expect(result[E(2)]).toEqual(["g4", "Office"]);
  expect(result[E(3)]).toEqual([]);
});

test("an Echo joins its endpoint through the dms serial number and device type", () => {
  const endpoint = lamp(9, { dmsBacked: true, dmsSerialNumber: "S1", dmsDeviceType: "T1" });
  const result = groupsOf(
    [echo("S1", "T1"), echo("S2", "T1"), endpoint],
    [group("g1", "Kitchen", [E(9)])],
  );
  expect(result["S1"]).toEqual(["Kitchen"]);
  expect(result["S2"]).toEqual([]);
});

test("a dms endpoint with another device type is not the Echo's endpoint", () => {
  const endpoint = lamp(9, { dmsBacked: true, dmsSerialNumber: "S1", dmsDeviceType: "OTHER" });
  expect(groupsOf([echo("S1", "T1"), endpoint], [group("g1", "Kitchen", [E(9)])])["S1"]).toEqual(
    [],
  );
  expect(
    groupsOf([echo("S1", undefined), endpoint], [group("g1", "Kitchen", [E(9)])])["S1"],
  ).toEqual(["Kitchen"]);
});

test("an Echo with no matching endpoint falls back to a direct member id match", () => {
  const result = groupsOf(
    [echo("S1", "T1")],
    [group("g1", "Den", ["S1"]), group("g2", "Hall", [E(1)])],
  );
  expect(result["S1"]).toEqual(["Den"]);
});

test("attachGroups does not mutate its input", () => {
  const devices = [lamp(1)];
  attachGroups(devices, [group("g1", "Office", [E(1)])]);
  expect(devices[0]!.groups).toEqual([]);
});
