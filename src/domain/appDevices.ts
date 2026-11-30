import type { Device } from "../utils/types.js";

// The Alexa phone and tablet app registers itself as a device of family VOX, named "This Device"
// by default. It is not a speaker: listing it as an Echo hides what the account really owns.
// VOX_ACCESSORY is a different family (accessories paired to an Echo) and is not an app.
export const APP_DEVICE_FAMILY = "VOX";
export const APP_DEVICE_NAME = "This Device";
export const APP_TYPE_LABEL = "VOX (Alexa app)";

export function isAlexaAppDevice(device: Device): boolean {
  if (device.kind !== "echo") return false;
  return device.type === APP_DEVICE_FAMILY || device.name === APP_DEVICE_NAME;
}

// What the type column shows: the raw family, or a label that says the entry is the Alexa app.
export function deviceTypeLabel(device: Device): string | undefined {
  if (isAlexaAppDevice(device)) return APP_TYPE_LABEL;
  return typeof device.type === "string" ? device.type : undefined;
}
