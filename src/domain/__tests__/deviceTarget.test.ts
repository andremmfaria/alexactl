import { expect, test } from "@jest/globals";
import { UsageError } from "../../utils/errors.js";
import type { Device } from "../../utils/types.js";
import {
  isEndpointId,
  resolveDeleteTarget,
  resolveDevice,
  resolveForgetTarget,
} from "../deviceTarget.js";

const smart = (id: string, applianceId: string, dmsBacked = false): Device => ({
  kind: "smarthome",
  id,
  name: "Lamp",
  type: "LIGHT",
  reachability: "unknown",
  groups: [],
  smarthome: {
    endpointId: id,
    applianceId,
    manufacturerName: undefined,
    connectedVia: undefined,
    enablement: "ENABLED",
    modelName: undefined,
    dmsBacked,
  },
});
const echo: Device = {
  kind: "echo",
  id: "G000",
  name: "Echo",
  type: "ECHO",
  reachability: "online",
  groups: [],
};
const lamp = smart("amzn1.alexa.endpoint.1", "SKILL_x#lamp");
const devices = [echo, lamp, smart("amzn1.alexa.endpoint.2", "AAA_y", true)];

test("an endpoint id resolves to its smart home device", () => {
  expect(resolveForgetTarget(devices, "amzn1.alexa.endpoint.1")).toBe(lamp);
  expect(isEndpointId("amzn1.alexa.endpoint.1")).toBe(true);
  expect(isEndpointId("SKILL_x#lamp")).toBe(false);
});

test("an applianceId is refused with a pointer to the endpoint id", () => {
  const err = (() => {
    try {
      return resolveForgetTarget(devices, "SKILL_x#lamp");
    } catch (e) {
      return e;
    }
  })();
  expect(err).toBeInstanceOf(UsageError);
  expect((err as Error).message).toMatch(/applianceId.*amzn1\.alexa\.endpoint\.1/);
});

test("Echo devices, Amazon registered endpoints and unknown ids are refused", () => {
  expect(() => resolveForgetTarget(devices, "G000")).toThrow(/Echo device/);
  expect(() => resolveForgetTarget(devices, "amzn1.alexa.endpoint.2")).toThrow(
    /registered by Amazon/,
  );
  expect(() => resolveForgetTarget(devices, "nope")).toThrow(/nothing deleted/);
});

test("a device whose id is not an endpoint id is refused", () => {
  expect(() => resolveForgetTarget([smart("a1", "SKILL_z")], "a1")).toThrow(/not an endpoint id/);
});

test("resolveDevice finds a device by id, applianceId or case-insensitive name", () => {
  const lamp = smart("amzn1.alexa.endpoint.1", "SKILL_a");
  const devices = [lamp, echo];
  expect(resolveDevice(devices, "G000")).toBe(echo);
  expect(resolveDevice(devices, "SKILL_a")).toBe(lamp);
  expect(resolveDevice(devices, " lamp ")).toBe(lamp);
});

test("resolveDevice refuses an ambiguous name with the candidate ids, and an unknown one", () => {
  const devices = [
    smart("amzn1.alexa.endpoint.1", "SKILL_a"),
    smart("amzn1.alexa.endpoint.2", "SKILL_b"),
  ];
  expect(() => resolveDevice(devices, "Lamp")).toThrow(
    /2 devices are named "Lamp".*endpoint\.1.*endpoint\.2/,
  );
  expect(() => resolveDevice(devices, "nope")).toThrow(UsageError);
});

test("resolveDeleteTarget takes an id of either kind, or a name that matches exactly one device", () => {
  expect(resolveDeleteTarget(devices, "G000")).toBe(echo);
  expect(resolveDeleteTarget(devices, "amzn1.alexa.endpoint.1")).toBe(lamp);
  expect(resolveDeleteTarget([echo], " echo ")).toBe(echo);
});

test("resolveDeleteTarget refuses an ambiguous name with every candidate, an applianceId and an unknown input", () => {
  expect(() => resolveDeleteTarget(devices, "lamp")).toThrow(/2 devices are named "lamp"/);
  expect(() => resolveDeleteTarget(devices, "lamp")).toThrow(/amzn1\.alexa\.endpoint\.2/);
  expect(() => resolveDeleteTarget(devices, "SKILL_x#lamp")).toThrow(
    /applianceId.*amzn1\.alexa\.endpoint\.1/,
  );
  expect(() => resolveDeleteTarget(devices, "nope")).toThrow(/nothing deleted/);
});
