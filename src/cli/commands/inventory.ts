import { findStaleDevices, type StaleFinding } from "../../domain/staleness.js";
import { compileFilter, deviceRecord, groupRecord } from "../../domain/filter.js";
import type { CommandContext, Renderer, TableColumn } from "../render.js";
import { deviceTypeLabel, isAlexaAppDevice } from "../../domain/appDevices.js";
import type { AlexaGateway, Device, Group } from "../../utils/types.js";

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

export interface DeviceTables {
  echoDevices: EchoRow[];
  smarthomeDevices: Device[];
}

// Reads the devices, and the groups only when the filter looks at the `group` field, and applies
// the filter. Without a filter nothing extra is read.
export async function readFilteredDevices(
  gateway: AlexaGateway,
  expression: string | undefined,
): Promise<{ devices: Device[]; groups: Group[] | undefined }> {
  const filter = expression === undefined ? undefined : compileFilter(expression);
  const needGroups = filter?.fields.has("group") ?? false;
  const [devices, groups] = await Promise.all([
    gateway.listDevices(),
    needGroups ? gateway.listGroups() : Promise.resolve(undefined),
  ]);
  return {
    devices: filter
      ? devices.filter((d) => filter.matches(deviceRecord(d, groups ?? [])))
      : devices,
    groups,
  };
}

export function deviceTables(devices: Device[]): DeviceTables {
  return {
    echoDevices: devices
      .filter((d) => d.kind === "echo")
      .map((d): EchoRow => ({
        ...d,
        appDevice: isAlexaAppDevice(d),
        typeLabel: deviceTypeLabel(d),
      })),
    smarthomeDevices: devices.filter((d) => d.kind === "smarthome"),
  };
}

export function printDeviceTables(
  render: Renderer,
  data: DeviceTables,
  line: (text: string) => void,
): void {
  line(`Echo devices: ${data.echoDevices.length}`);
  if (data.echoDevices.length > 0) render.table(DEVICE_COLUMNS, data.echoDevices);
  line("");
  line(`Smart home devices: ${data.smarthomeDevices.length}`);
  if (data.smarthomeDevices.length > 0) render.table(SMARTHOME_COLUMNS, data.smarthomeDevices);
}

export async function listInventory(
  { gateway, render }: CommandContext,
  filterExpression?: string,
) {
  const filter = filterExpression === undefined ? undefined : compileFilter(filterExpression);
  const [allDevices, allGroups] = await Promise.all([gateway.listDevices(), gateway.listGroups()]);
  const devices = filter
    ? allDevices.filter((d) => filter.matches(deviceRecord(d, allGroups)))
    : allDevices;
  const groups = filter ? allGroups.filter((g) => filter.matches(groupRecord(g))) : allGroups;
  const result = {
    ...deviceTables(devices),
    groups: groups.map((g) => ({ id: g.id, name: g.name, members: g.memberIds.length })),
  };

  render.print(result, (data, line) => {
    printDeviceTables(render, data, line);
    line("");
    line(`Groups: ${data.groups.length}`);
    if (data.groups.length > 0) render.table(GROUP_COLUMNS, data.groups);
  });
  return result;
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
