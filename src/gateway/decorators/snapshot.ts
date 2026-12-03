import path from "node:path";
import { resolveForgetTarget } from "../../domain/deviceTarget.js";
import { intercept } from "../intercept.js";
import { AlexaError, UsageError } from "../../utils/errors.js";
import { ensurePrivateDir, writePrivateFile } from "../../utils/privateFs.js";
import {
  OPERATIONS,
  OpKind,
  type AlexaGateway,
  type OperationMeta,
  type OperationName,
  type RoutineDraft,
} from "../../utils/types.js";

export interface SnapshotOptions {
  // Directory under the config dir; created with mode 0700 on first use.
  dir: string;
  // Called with the written file's path so the CLI can print it.
  onSnapshot?: (file: string) => void;
  now?: () => Date;
}

export const SNAPSHOT_FORMAT = "alexactl-snapshot";
export const SNAPSHOT_VERSION = 1;

// Returns null when there is nothing to record (a create).
type Collector = (
  gateway: AlexaGateway,
  args: unknown[],
) => Promise<Record<string, unknown> | null>;

// What is recorded before each destructive operation: the target as freshly read, plus whatever
// references it (group membership of a device, the full definition of a routine). A target that
// cannot be found in a fresh read is refused rather than deleted blind.
const COLLECTORS: Partial<Record<OperationName, Collector>> = {
  forgetEndpoint: async (gateway, args) => {
    const target = resolveForgetTarget(await gateway.listDevices(), String(args[0]));
    const ids = new Set([target.id, target.smarthome?.applianceId].filter(Boolean));
    const groups = (await gateway.listGroups()).filter((g) => g.memberIds.some((m) => ids.has(m)));
    return { target, groups };
  },
  // An Echo or app device is recorded with the groups that list it. The device type code the
  // caller passes must be the one of the freshly read record, so a stale or wrong code never runs.
  deregisterDevice: async (gateway, args) => {
    const serial = String(args[0]);
    const target = (await gateway.listDevices()).find((d) => d.kind === "echo" && d.id === serial);
    if (!target)
      throw new UsageError(`No Echo device found with serial "${serial}"; nothing deleted.`);
    if (target.echo?.deviceType !== String(args[1])) {
      throw new UsageError(
        `Device type "${String(args[1])}" does not match the record of ${serial}; nothing deleted.`,
      );
    }
    const groups = (await gateway.listGroups()).filter((g) => g.memberIds.includes(serial));
    return { target, groups };
  },
  // A member change is not destructive, but a wrong REPLACE degrades the group, so the group as it
  // stands is recorded first (a restore is a REPLACE from this record).
  setGroupMembers: async (gateway, args) => {
    const id = String(args[0]);
    const target = (await gateway.listGroups()).find((g) => g.id === id);
    if (!target) throw new UsageError(`No group found with id "${id}"; nothing changed.`);
    return { target };
  },
  deleteGroup: async (gateway, args) => {
    const id = String(args[0]);
    const target = (await gateway.listGroups()).find((g) => g.id === id);
    if (!target) throw new UsageError(`No group found with id "${id}"; nothing deleted.`);
    return { target };
  },
  // An edit replaces the whole routine, so the routine as it stands is recorded first (a create has
  // nothing to record). The record holds the full definition: Amazon's read shape, as read.
  saveRoutine: async (gateway, args) => {
    const id = (args[0] as RoutineDraft).id;
    return id ? { target: await gateway.getRoutine(id) } : null;
  },
  deleteRoutine: async (gateway, args) => ({ target: await gateway.getRoutine(String(args[0])) }),
  deleteNotification: async (gateway, args) => {
    const id = String(args[0]);
    const target = (await gateway.listAlarmsAndTimers()).find((n) => n.id === id);
    if (!target)
      throw new UsageError(`No alarm/timer/reminder found with id "${id}"; nothing deleted.`);
    return { target };
  },
};

// The first argument is an id, or a draft object whose id is the target.
const targetLabel = (arg: unknown): string =>
  typeof arg === "object" && arg !== null
    ? // eslint-disable-next-line @typescript-eslint/no-base-to-string -- the id is a string or number; objects fall through to the label as before
      String((arg as { id?: unknown }).id ?? "new")
    : String(arg);

const safe = (text: string) => text.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 80);

// "No snapshot, no delete": a snapshot failure (including an operation with no collector) aborts
// before the destructive call reaches the layers below. Sits under the dry-run guard, so a skipped
// delete writes nothing. A snapshot is a record, not an automatic restore point.
export function withSnapshot(gateway: AlexaGateway, options: SnapshotOptions): AlexaGateway {
  const now = options.now ?? (() => new Date());
  return intercept(gateway, async (op, args, next) => {
    const meta: OperationMeta = OPERATIONS[op];
    if (meta.kind !== OpKind.Destructive && !meta.snapshot) return next();
    const collect = COLLECTORS[op];
    if (!collect) throw new AlexaError(`No snapshot collector for ${op}; refusing to run it.`);

    const details = await collect(gateway, args);
    if (details === null) return next();
    const createdAt = now().toISOString();
    const file = path.join(
      options.dir,
      `${createdAt.replace(/[:.]/g, "-")}-${op}-${safe(targetLabel(args[0]))}.json`,
    );
    const document = {
      format: SNAPSHOT_FORMAT,
      version: SNAPSHOT_VERSION,
      createdAt,
      operation: op,
      args,
      ...details,
      note: "Record of the target before the change. Not an automatic restore point: a recreated object gets a new id and references to the old one are not restored.",
    };
    try {
      ensurePrivateDir(options.dir);
      writePrivateFile(file, JSON.stringify(document, null, 2), { exclusive: true });
    } catch (err) {
      throw new AlexaError(
        `Could not write the pre-change snapshot to ${file}; nothing ${meta.kind === OpKind.Destructive ? "deleted" : "changed"}.`,
        {
          cause: err,
        },
      );
    }
    options.onSnapshot?.(file);
    return next();
  });
}
