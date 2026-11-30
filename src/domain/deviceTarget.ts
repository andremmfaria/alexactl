import { UsageError } from "../utils/errors.js";
import type { Device } from "../utils/types.js";

export const ENDPOINT_ID_PREFIX = "amzn1.alexa.endpoint.";

export function isEndpointId(id: string): boolean {
  return id.startsWith(ENDPOINT_ID_PREFIX);
}

// Resolves what the operator typed for a read-only lookup: an exact id (Echo serial or endpoint
// id), a smart home applianceId, or a device name (case-insensitive). A name shared by several
// devices is refused with the candidate ids, never guessed. Pure.
export function resolveDevice(devices: Device[], idOrName: string): Device {
  const wanted = idOrName.trim();
  const byId =
    devices.find((d) => d.id === wanted) ??
    devices.find((d) => d.kind === "smarthome" && d.smarthome?.applianceId === wanted);
  if (byId) return byId;
  const lower = wanted.toLowerCase();
  const byName = devices.filter((d) => d.name !== undefined && d.name.toLowerCase() === lower);
  if (byName.length === 1) return byName[0]!;
  if (byName.length > 1) {
    throw new UsageError(
      `${byName.length} devices are named "${wanted}"; pass one of these ids: ${byName
        .map((d) => d.id)
        .join(", ")}`,
    );
  }
  throw new UsageError(`No device found with id or name "${wanted}".`);
}

// Resolves what the operator typed to the one smart home device a forget may target. Pure.
// The accepted input is the endpoint id that `inventory` prints. The applianceId and the display
// name are different identifiers and are refused with a pointer to the right one, and Echo class
// (Amazon registered) endpoints are never a delete target.
export function resolveForgetTarget(devices: Device[], id: string): Device {
  const byEndpoint = devices.find((d) => d.id === id);
  if (byEndpoint) {
    if (byEndpoint.kind !== "smarthome") {
      throw new UsageError(`${id} is an Echo device, which is never a delete target.`);
    }
    if (byEndpoint.smarthome?.dmsBacked) {
      throw new UsageError(
        `${id} is registered by Amazon itself (Echo class endpoint) and is never a delete target.`,
      );
    }
    if (!isEndpointId(byEndpoint.id)) {
      throw new UsageError(
        `${id} is not an endpoint id (${ENDPOINT_ID_PREFIX}*); nothing deleted.`,
      );
    }
    return byEndpoint;
  }
  const byAppliance = devices.find(
    (d) => d.kind === "smarthome" && d.smarthome?.applianceId === id,
  );
  if (byAppliance) {
    throw new UsageError(
      `${id} is an applianceId. Pass the endpoint id that "alexactl inventory" shows: ${byAppliance.id}`,
    );
  }
  throw new UsageError(`No smart home device found with endpoint id "${id}"; nothing deleted.`);
}
