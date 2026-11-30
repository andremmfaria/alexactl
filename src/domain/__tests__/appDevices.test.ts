import { expect, test } from "@jest/globals";
import type { Device } from "../../utils/types.js";
import { deviceTypeLabel, isAlexaAppDevice } from "../appDevices.js";

const device = (kind: Device["kind"], type: unknown, name?: string): Device => ({
  kind,
  id: "x",
  name,
  type,
  reachability: "online",
  groups: [],
});

test("VOX family and the This Device name are Alexa app entries", () => {
  expect(isAlexaAppDevice(device("echo", "VOX", "Phone"))).toBe(true);
  expect(isAlexaAppDevice(device("echo", "ECHO", "This Device"))).toBe(true);
  expect(deviceTypeLabel(device("echo", "VOX"))).toBe("VOX (Alexa app)");
});

test("real speakers, VOX_ACCESSORY and smart home devices are not app entries", () => {
  expect(isAlexaAppDevice(device("echo", "ECHO", "Kitchen"))).toBe(false);
  expect(isAlexaAppDevice(device("echo", "VOX_ACCESSORY", "Remote"))).toBe(false);
  expect(isAlexaAppDevice(device("smarthome", "VOX", "This Device"))).toBe(false);
  expect(deviceTypeLabel(device("echo", "VOX_ACCESSORY"))).toBe("VOX_ACCESSORY");
  expect(deviceTypeLabel(device("echo", { odd: true }))).toBeUndefined();
});
