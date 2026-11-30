import { expect, test } from "@jest/globals";
import type { Device, Group } from "../../utils/types.js";
import { checkGroups, parseEchoMember } from "../groupCheck.js";

const E = (n: number) => `amzn1.alexa.endpoint.${n}`;
const lamp = (n: number): Device => ({
  kind: "smarthome",
  id: E(n),
  name: `Lamp ${n}`,
  type: "LIGHT",
  reachability: "online",
  groups: [],
});
const echo = (serial: string, deviceType: string): Device => ({
  kind: "echo",
  id: serial,
  name: `Echo ${serial}`,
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

test("a clean account reports nothing", () => {
  const report = checkGroups([group("g1", "Office", [E(1), E(2)])], [lamp(1), lamp(2)]);
  expect(report.groups).toEqual([
    {
      id: "g1",
      name: "Office",
      members: 2,
      dangling: [],
      duplicates: [],
      unresolved: [],
      empty: false,
    },
  ]);
  expect(report.summary).toMatchObject({ groups: 1, members: 2, clean: true, shared: [] });
});

test("an endpoint id missing from the inventory is dangling", () => {
  const report = checkGroups([group("g1", "Office", [E(1), E(9)])], [lamp(1)]);
  expect(report.groups[0]?.dangling).toEqual([E(9)]);
  expect(report.summary).toMatchObject({ danglingMembers: 1, clean: false });
});

test("a repeated member id is a duplicate, listed once, and counted in members", () => {
  const report = checkGroups([group("g1", "Office", [E(1), E(1), E(1)])], [lamp(1)]);
  expect(report.groups[0]).toMatchObject({ members: 3, duplicates: [E(1)], dangling: [] });
  expect(report.summary.clean).toBe(false);
});

test("an empty group is a finding", () => {
  const report = checkGroups([group("g1", "Nothing", [])], []);
  expect(report.groups[0]?.empty).toBe(true);
  expect(report.summary).toMatchObject({ emptyGroups: 1, clean: false });
});

test("Echo members resolve by serial or by a JSON string, and unknown ones are unresolved", () => {
  const json = (dsn: string, deviceType: string) => JSON.stringify({ dsn, deviceType });
  const report = checkGroups(
    [group("g1", "Room", ["S1", json("S2", "T1"), json("S2", "OTHER"), "S3", "{broken"])],
    [echo("S1", "T0"), echo("S2", "T1")],
  );
  expect(report.groups[0]?.unresolved).toEqual([json("S2", "OTHER"), "S3", "{broken"]);
  expect(report.groups[0]?.dangling).toEqual([]);
});

test("a device in several groups is reported as shared and does not make the scan unclean", () => {
  const report = checkGroups(
    [
      group("g1", "A", [E(1), "S1"]),
      group("g2", "B", [E(1), "S1"]),
      group("g3", undefined, [E(2)]),
    ],
    [lamp(1), lamp(2), echo("S1", "T")],
  );
  expect(report.summary.shared).toEqual([
    { id: E(1), name: "Lamp 1", groups: ["A", "B"] },
    { id: "S1", name: "Echo S1", groups: ["A", "B"] },
  ]);
  expect(report.summary.clean).toBe(true);
});

test("keep limits the reported groups but sharing is judged against all groups", () => {
  const report = checkGroups(
    [group("g1", "A", [E(1)]), group("g2", "B", [E(1)]), group("g3", "C", [E(2)])],
    [lamp(1), lamp(2)],
    (g) => g.id === "g1",
  );
  expect(report.groups.map((g) => g.id)).toEqual(["g1"]);
  expect(report.summary.groups).toBe(1);
  expect(report.summary.shared).toEqual([{ id: E(1), name: "Lamp 1", groups: ["A", "B"] }]);
});

test("parseEchoMember reads a bare serial, a JSON string and leaves endpoint ids alone", () => {
  expect(parseEchoMember(E(1))).toBeUndefined();
  expect(parseEchoMember("S1")).toEqual({ serial: "S1", deviceType: undefined });
  expect(parseEchoMember('{"dsn":"S1","deviceType":"T"}')).toEqual({
    serial: "S1",
    deviceType: "T",
  });
  expect(parseEchoMember('{"x":1}')).toEqual({ serial: "", deviceType: undefined });
});
