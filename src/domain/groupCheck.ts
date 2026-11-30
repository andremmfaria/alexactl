import type { Device, Group } from "../utils/types.js";
import { isEndpointId } from "./deviceTarget.js";

// Read-only integrity scan of the groups list against the device inventory. Pure.
//
// A member is one of three things:
// - an endpoint id (amzn1.alexa.endpoint.*): known when a smart home device carries that id,
//   otherwise dangling;
// - an Echo entry, either a bare serial or a JSON string with dsn and deviceType: known when an
//   Echo device has that serial (and device type, when the entry names one), otherwise unresolved;
// Shared devices (one device in several groups) are reported but are not a finding: a light in a
// room group and a function group is normal.

export interface GroupCheckGroup {
  id: string;
  name: string | undefined;
  members: number;
  dangling: string[];
  duplicates: string[];
  unresolved: string[];
  empty: boolean;
}

export interface SharedDevice {
  id: string;
  name: string | undefined;
  groups: string[];
}

export interface GroupCheckSummary {
  groups: number;
  members: number;
  emptyGroups: number;
  danglingMembers: number;
  duplicateMembers: number;
  unresolvedMembers: number;
  shared: SharedDevice[];
  // No dangling, duplicate or unresolved member and no empty group. Shared devices do not count.
  clean: boolean;
}

export interface GroupCheckReport {
  groups: GroupCheckGroup[];
  summary: GroupCheckSummary;
}

interface EchoRef {
  serial: string;
  deviceType: string | undefined;
}

// The Echo reference an entry stands for, or undefined when it is an endpoint id.
export function parseEchoMember(member: string): EchoRef | undefined {
  if (isEndpointId(member)) return undefined;
  const text = member.trim();
  if (text.startsWith("{")) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (parsed !== null && typeof parsed === "object") {
        const { dsn, deviceType } = parsed as Record<string, unknown>;
        if (typeof dsn === "string" && dsn !== "") {
          return {
            serial: dsn,
            deviceType: typeof deviceType === "string" ? deviceType : undefined,
          };
        }
      }
    } catch {
      // Not JSON: falls through to the unresolved case below.
    }
    return { serial: "", deviceType: undefined };
  }
  return { serial: text, deviceType: undefined };
}

const labelOf = (group: Group): string =>
  group.name !== undefined && group.name !== "" ? group.name : group.id;

// `keep` limits the reported groups (the --filter); sharing is still judged against all groups.
export function checkGroups(
  groups: Group[],
  devices: Device[],
  keep: (group: Group) => boolean = () => true,
): GroupCheckReport {
  const endpointNames = new Map<string, string | undefined>();
  for (const d of devices) if (d.kind === "smarthome") endpointNames.set(d.id, d.name);
  const echoes = devices.filter((d) => d.kind === "echo");

  const findEcho = (ref: EchoRef): Device | undefined =>
    ref.serial === ""
      ? undefined
      : echoes.find(
          (d) =>
            d.id === ref.serial &&
            (ref.deviceType === undefined ||
              d.echo?.deviceType === undefined ||
              d.echo.deviceType === ref.deviceType),
        );

  // key (endpoint id or Echo serial) -> names of the groups that hold it
  const holders = new Map<string, { name: string | undefined; groups: Set<string> }>();
  const everyRow = groups.map((group): GroupCheckGroup => {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    const dangling: string[] = [];
    const unresolved: string[] = [];
    for (const member of group.memberIds) {
      if (seen.has(member)) {
        duplicates.add(member);
        continue;
      }
      seen.add(member);
      let key = member;
      let name: string | undefined;
      const ref = parseEchoMember(member);
      if (ref === undefined) {
        if (endpointNames.has(member)) name = endpointNames.get(member);
        else dangling.push(member);
      } else {
        const echo = findEcho(ref);
        if (echo) {
          key = echo.id;
          name = echo.name;
        } else {
          unresolved.push(member);
        }
      }
      const holder = holders.get(key) ?? { name, groups: new Set<string>() };
      holder.groups.add(labelOf(group));
      holders.set(key, holder);
    }
    return {
      id: group.id,
      name: group.name,
      members: group.memberIds.length,
      dangling,
      duplicates: [...duplicates],
      unresolved,
      empty: group.memberIds.length === 0,
    };
  });

  const rows = everyRow.filter((_, i) => keep(groups[i]!));
  const shownLabels = new Set(groups.filter(keep).map(labelOf));
  const shared: SharedDevice[] = [...holders.entries()]
    .filter(([, h]) => h.groups.size > 1 && [...h.groups].some((g) => shownLabels.has(g)))
    .map(([id, h]) => ({ id, name: h.name, groups: [...h.groups].sort() }));
  const sum = (pick: (g: GroupCheckGroup) => number) => rows.reduce((n, g) => n + pick(g), 0);
  const summary: GroupCheckSummary = {
    groups: rows.length,
    members: sum((g) => g.members),
    emptyGroups: rows.filter((g) => g.empty).length,
    danglingMembers: sum((g) => g.dangling.length),
    duplicateMembers: sum((g) => g.duplicates.length),
    unresolvedMembers: sum((g) => g.unresolved.length),
    shared,
    clean: false,
  };
  summary.clean =
    summary.emptyGroups +
      summary.danglingMembers +
      summary.duplicateMembers +
      summary.unresolvedMembers ===
    0;
  return { groups: rows, summary };
}
