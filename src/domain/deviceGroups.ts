import type { Device, Group } from "../utils/types.js";

// Fills `Device.groups` from the groups list. Wire adapters leave it empty because the join needs
// both lists (devices and groups), which no single Amazon call returns.
//
// Smart home device: the groups whose members include its endpoint id.
// Echo device: Amazon lists an Echo in a group by the id of its own endpoint, not by serial. That
// endpoint is the one whose legacyIdentifiers.dmsIdentifier carries the Echo serial number (and
// device type, when both sides have one). When no such endpoint is among the devices, a group
// member equal to the Echo id (its serial) is accepted as a direct match.
// Names are deduplicated and sorted; a group without a name counts by its id.

const byName = (a: string, b: string) => a.localeCompare(b, "en");

function groupLabel(group: Group): string {
  return group.name !== undefined && group.name !== "" ? group.name : group.id;
}

function namesOf(groups: Group[], memberIds: ReadonlySet<string>): string[] {
  const names = groups.filter((g) => g.memberIds.some((m) => memberIds.has(m))).map(groupLabel);
  return [...new Set(names)].sort(byName);
}

// The endpoint ids that stand for one Echo device.
function echoEndpointIds(echo: Device, devices: Device[]): string[] {
  const type = echo.echo?.deviceType;
  return devices
    .filter(
      (d) =>
        d.kind === "smarthome" &&
        d.smarthome?.dmsSerialNumber === echo.id &&
        (type === undefined ||
          d.smarthome.dmsDeviceType === undefined ||
          d.smarthome.dmsDeviceType === type),
    )
    .map((d) => d.id);
}

export function attachGroups(devices: Device[], groups: Group[]): Device[] {
  return devices.map((device) => {
    let ids: string[];
    if (device.kind === "echo") {
      const endpoints = echoEndpointIds(device, devices);
      ids = endpoints.length > 0 ? endpoints : [device.id];
    } else {
      ids = [device.id];
    }
    return { ...device, groups: namesOf(groups, new Set(ids)) };
  });
}
