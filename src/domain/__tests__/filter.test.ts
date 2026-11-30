import { expect, test } from "@jest/globals";
import { UsageError } from "../../utils/errors.js";
import type { Device, Group } from "../../utils/types.js";
import { attachGroups } from "../deviceGroups.js";
import {
  MAX_PATTERN_LENGTH,
  applyFilter,
  compileFilter,
  deviceRecord,
  groupRecord,
  routineRecord,
} from "../filter.js";

const echo = (id: string, name: string, type: string): Device => ({
  kind: "echo",
  id,
  name,
  type,
  reachability: "online",
  groups: [],
});
const smart = (id: string, name: string, type: string, manufacturer: string): Device => ({
  kind: "smarthome",
  id,
  name,
  type,
  reachability: "offline",
  groups: [],
  smarthome: {
    endpointId: id,
    applianceId: `SKILL_${name}`,
    manufacturerName: manufacturer,
    connectedVia: undefined,
    enablement: "ENABLED",
    modelName: "M-100",
    dmsBacked: false,
  },
});
const devices = [
  echo("G000A", "Kitchen Echo", "ECHO"),
  echo("G000B", "Office Dot", "TABLET"),
  smart("amzn1.alexa.endpoint.1", "Desk Lamp", "LIGHT", "Acme"),
  smart("amzn1.alexa.endpoint.2", "Hall Plug", "TV", "Globex"),
];
const groups: Group[] = [
  {
    id: "grp-1",
    name: "Office",
    memberIds: ["amzn1.alexa.endpoint.1", "G000B"],
    source: "graphql",
  },
];

const grouped = attachGroups(devices, [
  ...groups,
  {
    id: "grp-2",
    name: "Bedroom Lights",
    memberIds: ["amzn1.alexa.endpoint.1", "amzn1.alexa.endpoint.2"],
    source: "graphql",
  },
]);
const ids = (expr: string) => applyFilter(grouped, expr, deviceRecord).map((d) => d.id);

test("field:value is a case-insensitive substring on that field only", () => {
  expect(ids("name:kitchen")).toEqual(["G000A"]);
  expect(ids("NAME:ECHO")).toEqual(["G000A"]);
  expect(ids("status:off")).toEqual(["amzn1.alexa.endpoint.1", "amzn1.alexa.endpoint.2"]);
  expect(ids("manufacturer:glob")).toEqual(["amzn1.alexa.endpoint.2"]);
  expect(ids("model:m-1")).toEqual(["amzn1.alexa.endpoint.1", "amzn1.alexa.endpoint.2"]);
});

test("field:{regex} is a case-insensitive regex, with optional quotes inside the braces", () => {
  expect(ids("type:{^T.*}")).toEqual(["G000B", "amzn1.alexa.endpoint.2"]);
  expect(ids("type:{'^T.*'}")).toEqual(["G000B", "amzn1.alexa.endpoint.2"]);
  expect(ids('type:{"^t.*"}')).toEqual(["G000B", "amzn1.alexa.endpoint.2"]);
  expect(ids("name:{^desk}")).toEqual(["amzn1.alexa.endpoint.1"]);
});

test("a bare term is a substring, or a regex when it has metacharacters", () => {
  expect(ids("lamp")).toEqual(["amzn1.alexa.endpoint.1"]);
  expect(ids("acme")).toEqual(["amzn1.alexa.endpoint.1"]);
  expect(ids("m-100")).toEqual(["amzn1.alexa.endpoint.1", "amzn1.alexa.endpoint.2"]);
  expect(ids("^G000")).toEqual(["G000A", "G000B"]);
  expect(ids("{^kitchen}")).toEqual(["G000A"]);
  // Bare terms look at id, name, type, manufacturer and model only.
  expect(ids("hall")).toEqual(["amzn1.alexa.endpoint.2"]);
  expect(ids("status")).toEqual([]);
});

test("| is OR, & is AND and binds tighter", () => {
  expect(ids("name:kitchen|name:lamp")).toEqual(["G000A", "amzn1.alexa.endpoint.1"]);
  expect(ids("kind:smarthome&status:offline&name:plug")).toEqual(["amzn1.alexa.endpoint.2"]);
  expect(ids("name:kitchen|kind:smarthome&name:plug")).toEqual(["G000A", "amzn1.alexa.endpoint.2"]);
  expect(ids("name:kitchen&name:lamp")).toEqual([]);
});

test("the documented example matches type T devices or any endpoint id", () => {
  expect(ids("type:{'^T.*'}|amzn1.alexa.endpoint.*")).toEqual([
    "G000B",
    "amzn1.alexa.endpoint.1",
    "amzn1.alexa.endpoint.2",
  ]);
});

test("| and & inside braces belong to the regex", () => {
  expect(ids("name:{^(kitchen|office)}")).toEqual(["G000A", "G000B"]);
  expect(ids("name:{x{1,2}|lamp}")).toEqual(["amzn1.alexa.endpoint.1"]);
});

test("the kind field", () => {
  expect(ids("kind:echo")).toEqual(["G000A", "G000B"]);
});

test("groups:value is a substring and groups:{regex} a regex, matching when ANY group matches", () => {
  expect(ids("groups:office")).toEqual(["G000B", "amzn1.alexa.endpoint.1"]);
  expect(ids("groups:bed")).toEqual(["amzn1.alexa.endpoint.1", "amzn1.alexa.endpoint.2"]);
  expect(ids("groups:{^Bed}")).toEqual(["amzn1.alexa.endpoint.1", "amzn1.alexa.endpoint.2"]);
  expect(ids("groups:{^Office$}")).toEqual(["G000B", "amzn1.alexa.endpoint.1"]);
  expect(ids("groups:{^nope$}")).toEqual([]);
  // A group id is not a group name.
  expect(ids("groups:grp-1")).toEqual([]);
});

test("the old group and room fields are gone", () => {
  expect(() => compileFilter("group:office")).toThrow(/unknown field "group"/);
  expect(() => compileFilter("room:hall")).toThrow(/unknown field "room"/);
});

test("the type field also matches the app label of an Alexa app device", () => {
  const app = echo("G000C", "This Device", "VOX");
  const matched = applyFilter([app], "type:app", deviceRecord);
  expect(matched).toHaveLength(1);
  expect(applyFilter([app], "type:vox", deviceRecord)).toHaveLength(1);
});

test("group and routine records", () => {
  const filter = compileFilter("kind:group&groups:off");
  expect(filter.matches(groupRecord({ id: "g1", name: "Office" }))).toBe(true);
  expect(filter.matches(groupRecord({ id: "g1", name: "Hall" }))).toBe(false);
  expect(compileFilter("groups:g1").matches(groupRecord({ id: "g1", name: undefined }))).toBe(true);
  const routine = routineRecord({ id: "r1", name: null, status: "ENABLED" });
  expect(compileFilter("status:enabled&r1").matches(routine)).toBe(true);
  expect(compileFilter("name:x").matches(routine)).toBe(false);
});

test("without an expression the list is returned unchanged", () => {
  expect(applyFilter(devices, undefined, deviceRecord)).toBe(devices);
});

test("bad input is a UsageError with a clear message", () => {
  const bad = (expr: string) => {
    try {
      compileFilter(expr);
    } catch (err) {
      expect(err).toBeInstanceOf(UsageError);
      return (err as Error).message;
    }
    throw new Error(`expected "${expr}" to be refused`);
  };
  expect(bad("colour:red")).toMatch(/unknown field "colour".*Fields: id, name/);
  expect(bad("name:{[}")).toMatch(/not a valid regular expression/);
  expect(bad("")).toMatch(/empty/);
  expect(bad("a||b")).toMatch(/empty term/);
  expect(bad("a|")).toMatch(/empty term/);
  expect(bad("name:")).toMatch(/no value/);
  expect(bad("name:{abc")).toMatch(/unbalanced/);
  expect(bad("name:abc}")).toMatch(/unbalanced/);
  expect(bad("name:{}")).toMatch(/empty regular expression/);
});

test("catastrophic patterns, long patterns and long expressions are refused", () => {
  expect(() => compileFilter("name:{(a+)+$}")).toThrow(/refused/);
  expect(() => compileFilter("name:{(.*)*}")).toThrow(/refused/);
  expect(() => compileFilter("name:{(a)\\1}")).toThrow(/refused/);
  expect(() => compileFilter(`name:{${"a".repeat(MAX_PATTERN_LENGTH + 1)}}`)).toThrow(/longer/);
  expect(() => compileFilter("a".repeat(1001))).toThrow(UsageError);
  expect(() => compileFilter(Array.from({ length: 33 }, () => "a").join("|"))).toThrow(/terms/);
});

test("a regex gets no user flags, only case insensitivity", () => {
  expect(() => compileFilter("name:{(?i)kitchen}")).toThrow(UsageError);
  expect(ids("name:{KITCHEN}")).toEqual(["G000A"]);
});
