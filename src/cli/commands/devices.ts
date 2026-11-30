import {
  resolveDeleteTarget,
  resolveDevice,
  resolveForgetTarget,
} from "../../domain/deviceTarget.js";
import { deviceTypeLabel } from "../../domain/appDevices.js";
import { UsageError } from "../../utils/errors.js";
import type { Device } from "../../utils/types.js";
import { printOutcome, type CommandContext } from "../render.js";
import { deviceTables, printDeviceTables, readFilteredDevices } from "./inventory.js";

// `devices list`: the device tables of the inventory, without groups.
export async function listDevices(ctx: CommandContext, filterExpression?: string) {
  const { devices } = await readFilteredDevices(ctx.gateway, filterExpression);
  const result = deviceTables(devices);
  ctx.render.print(result, (data, line) => printDeviceTables(ctx.render, data, line));
  return result;
}

export interface DeviceDetail {
  device: Device;
  // Groups that list this device's id among their members.
  groups: Array<{ id: string; name: string | undefined }>;
}

// Read-only. Prints the whole record of one device, plus the groups it belongs to.
export async function showDevice({ gateway, render }: CommandContext, idOrName: string) {
  const [devices, groups] = await Promise.all([gateway.listDevices(), gateway.listGroups()]);
  const device = resolveDevice(devices, idOrName);
  const result: DeviceDetail = {
    device,
    groups: groups
      .filter((g) => g.memberIds.includes(device.id))
      .map((g) => ({ id: g.id, name: g.name })),
  };
  render.print(result, (data, line) => {
    const field = (label: string, value: unknown) =>
      line(
        `${label.padEnd(18)}${value === undefined || value === null || value === "" ? "-" : String(value)}`,
      );
    const d = data.device;
    field("id", d.id);
    field("kind", d.kind === "echo" ? "Echo device" : "Smart home device");
    field("name", d.name);
    field("type", deviceTypeLabel(d));
    field("status", d.reachability);
    field("room", d.room);
    if (d.echo) {
      field("serial", d.id);
      field("device type code", d.echo.deviceType);
      field("software version", d.echo.softwareVersion);
      field("mac address", d.echo.macAddress);
      field("cluster members", d.echo.clusterMembers.join(", "));
      field("parent clusters", d.echo.parentClusters.join(", "));
      field("capabilities", d.echo.capabilities.join(", "));
    }
    if (d.smarthome) {
      field("appliance id", d.smarthome.applianceId);
      field("manufacturer", d.smarthome.manufacturerName);
      field("model", d.smarthome.modelName);
      field("connected via", d.smarthome.connectedVia);
      field("enablement", d.smarthome.enablement);
      field("amazon registered", d.smarthome.dmsBacked ? "yes" : "no");
    }
    field("groups", data.groups.map((g) => (g.name ? `${g.name} (${g.id})` : g.id)).join(", "));
  });
  return result;
}

export async function renameDevice(ctx: CommandContext, device: string, newName: string) {
  const outcome = await ctx.gateway.renameDevice(device, newName);
  return printOutcome(ctx.render, outcome, { deviceId: device, newName });
}

// EXPERIMENTAL, destructive. The target is resolved through a fresh inventory read first, also in
// a dry run, so an ambiguous or wrong argument is refused before anything is previewed. The kind
// of the record decides the route: a smart home device is forgotten (GraphQL forgetEndpoint, never
// an Amazon registered Echo class endpoint), an Echo or app device is deregistered by serial
// (DELETE /api/devices/device/<serial>?deviceType=<type>, the type code comes from its record).
export async function deleteDevice(ctx: CommandContext, idOrName: string) {
  const devices = await ctx.gateway.listDevices();
  const target = resolveDeleteTarget(devices, idOrName);
  if (target.kind === "smarthome") {
    const forgettable = resolveForgetTarget(devices, target.id);
    const outcome = await ctx.gateway.forgetEndpoint(forgettable.id);
    return printOutcome(ctx.render, outcome, {
      deviceId: forgettable.id,
      name: forgettable.name,
      kind: forgettable.kind,
    });
  }
  const deviceType = target.echo?.deviceType;
  if (!deviceType) {
    throw new UsageError(
      `${target.id} has no device type code in its record, which a deregistration needs; nothing deleted.`,
    );
  }
  const outcome = await ctx.gateway.deregisterDevice(target.id, deviceType);
  return printOutcome(ctx.render, outcome, {
    deviceId: target.id,
    name: target.name,
    kind: target.kind,
    deviceType,
  });
}
