import { z } from "zod";
import { ResponseShapeError } from "../../utils/errors.js";
import { Reachability, type Device } from "../../utils/types.js";

// Wire schema for alexa-remote2 getDevices: { devices: [...] }. Confirmed against one real account
// (17 devices): serialNumber, accountName, deviceFamily and a boolean online are present on every
// device; deviceLocationName was absent on all of them, so room is null for every Echo there.
export const echoDeviceSchema = z.looseObject({
  serialNumber: z.string().min(1),
  accountName: z.string().nullish(),
  deviceFamily: z.unknown(),
  online: z.boolean().nullish(),
  deviceLocationName: z.string().nullish(),
});
export const echoDevicesSchema = z.looseObject({ devices: z.array(echoDeviceSchema) });

export function parseEchoDevices(raw: unknown, endpoint: string): Device[] {
  const parsed = echoDevicesSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ResponseShapeError(endpoint, "expected { devices: [...] }", parsed.error);
  }
  return parsed.data.devices.map((d): Device => ({
    kind: "echo",
    id: d.serialNumber,
    name: d.accountName ?? undefined,
    type: d.deviceFamily,
    reachability:
      d.online === true
        ? Reachability.Online
        : d.online === false
          ? Reachability.Offline
          : Reachability.Unknown,
    room: d.deviceLocationName || null,
  }));
}
