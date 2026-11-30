import { resolveDevice, resolveForgetTarget } from "../../domain/deviceTarget.js";
import { findStaleDevices, type StaleFinding } from "../../domain/staleness.js";
import { printOutcome, type CommandContext, type TableColumn } from "../render.js";
import { deviceTypeLabel, isAlexaAppDevice } from "../../domain/appDevices.js";
import type { Device } from "../../utils/types.js";

// Echo rows carry two derived fields next to the device record: whether the entry is the Alexa app
// and the type label shown in the table. Everything else is the plain device, so --json only gains
// these two keys.
type EchoRow = Device & { appDevice: boolean; typeLabel: string | undefined };

const DEVICE_COLUMNS: TableColumn<EchoRow>[] = [
  { header: "id", value: (d) => d.id },
  { header: "name", value: (d) => d.name },
  { header: "type", value: (d) => d.typeLabel },
  { header: "status", value: (d) => d.reachability },
  { header: "room", value: (d) => d.room },
];

const SMARTHOME_COLUMNS: TableColumn<Device>[] = [
  { header: "id", value: (d) => d.id },
  { header: "name", value: (d) => d.name },
  { header: "type", value: (d) => (typeof d.type === "string" ? d.type : undefined) },
  { header: "manufacturer", value: (d) => d.smarthome?.manufacturerName },
  { header: "model", value: (d) => d.smarthome?.modelName },
  { header: "status", value: (d) => d.reachability },
  { header: "room", value: (d) => d.room },
];

const GROUP_COLUMNS: TableColumn<{ id: string; name: string | undefined; members: number }>[] = [
  { header: "id", value: (g) => g.id },
  { header: "name", value: (g) => g.name },
  { header: "members", value: (g) => g.members },
];

const STALE_COLUMNS: TableColumn<StaleFinding>[] = [
  { header: "confidence", value: (f) => f.confidence },
  { header: "id", value: (f) => f.id },
  { header: "name", value: (f) => f.name ?? "(unnamed)" },
  { header: "source", value: (f) => f.source },
  { header: "status", value: (f) => f.reachability },
  { header: "enablement", value: (f) => f.enablement ?? "unknown" },
  { header: "reasons", value: (f) => f.reasons.join("; ") },
];

export async function listInventory({ gateway, render }: CommandContext) {
  const [devices, groups] = await Promise.all([gateway.listDevices(), gateway.listGroups()]);
  const result = {
    echoDevices: devices
      .filter((d) => d.kind === "echo")
      .map((d): EchoRow => ({
        ...d,
        appDevice: isAlexaAppDevice(d),
        typeLabel: deviceTypeLabel(d),
      })),
    smarthomeDevices: devices.filter((d) => d.kind === "smarthome"),
    groups: groups.map((g) => ({ id: g.id, name: g.name, members: g.memberIds.length })),
  };

  render.print(result, (data, line) => {
    line(`Echo devices: ${data.echoDevices.length}`);
    if (data.echoDevices.length > 0) render.table(DEVICE_COLUMNS, data.echoDevices);
    line("");
    line(`Smart home devices: ${data.smarthomeDevices.length}`);
    if (data.smarthomeDevices.length > 0) render.table(SMARTHOME_COLUMNS, data.smarthomeDevices);
    line("");
    line(`Groups: ${data.groups.length}`);
    if (data.groups.length > 0) render.table(GROUP_COLUMNS, data.groups);
  });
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

export async function renameDevice(ctx: CommandContext, deviceId: string, newName: string) {
  const outcome = await ctx.gateway.renameDevice(deviceId, newName);
  return printOutcome(ctx.render, outcome, { deviceId, newName });
}

// EXPERIMENTAL: GraphQL forgetEndpoint. Scoped to smart home entities only (never Echo hardware):
// those are the devices that accumulate ghost duplicates after re-pairing a hub or skill. The id
// must be the endpoint id that `inventory` prints; it is resolved against a fresh read first, also
// in a dry run, so a wrong kind of id is refused before anything is previewed as deletable.
export async function deleteSmarthomeDevice(ctx: CommandContext, deviceId: string) {
  const target = resolveForgetTarget(await ctx.gateway.listDevices(), deviceId);
  const outcome = await ctx.gateway.forgetEndpoint(target.id);
  return printOutcome(ctx.render, outcome, { deviceId: target.id, name: target.name });
}

// Read-only report. Calls listDevices only and has no delete path; use --json (global flag) for
// machine-readable output. Rows are heuristics with reasons, not a deletion list.
export async function staleReport({ gateway, render }: CommandContext) {
  const report = findStaleDevices(await gateway.listDevices());
  render.print(report, (data, line) => {
    line(`Scanned ${data.scanned} smart home device(s); ${data.findings.length} row(s) flagged.`);
    if (data.findings.length > 0) render.table(STALE_COLUMNS, data.findings);
    for (const w of data.warnings) line(`warning: ${w}`);
    line("This is a heuristic report. Nothing was changed and nothing here is a deletion list.");
  });
  return report;
}
