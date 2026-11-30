import fs from "node:fs";
import { decideWrite } from "../../gateway/decorators/dryRunGuard.js";
import {
  ROUTINES_EXPORT_FORMAT,
  ROUTINES_EXPORT_VERSION,
  routineFromRead,
  routinesExportSchema,
  type ExportedRoutine,
} from "../../gateway/wire/routineConvert.js";
import { compileFilter, routineRecord } from "../../domain/filter.js";
import { assertNotSensitive } from "../../domain/routineSensitivity.js";
import { UsageError } from "../../utils/errors.js";
import { writePrivateFile } from "../../utils/privateFs.js";
import {
  OpKind,
  RoutineStatus,
  SKIP_MESSAGES,
  type PortableRoutine,
  type WriteFlags,
} from "../../utils/types.js";
import { printOutcome, type CommandContext } from "../render.js";

export { ROUTINES_EXPORT_FORMAT, ROUTINES_EXPORT_VERSION };

export async function listRoutines({ gateway, render }: CommandContext, filterExpression?: string) {
  const filter = filterExpression === undefined ? undefined : compileFilter(filterExpression);
  const all = await gateway.listRoutines();
  const result = (filter ? all.filter((r) => filter.matches(routineRecord(r))) : all).map((r) => ({
    id: r.id,
    name: r.name,
    status: r.status,
  }));
  render.print(result, (data, line) => {
    if (data.length === 0) return line("No routines.");
    render.table(
      [
        { header: "id", value: (r) => r.id },
        { header: "name", value: (r) => r.name || "(unnamed)" },
        { header: "status", value: (r) => r.status },
      ],
      data,
    );
  });
  return result;
}

export interface RoutinesExport {
  format: typeof ROUTINES_EXPORT_FORMAT;
  version: typeof ROUTINES_EXPORT_VERSION;
  exportedAt: string;
  importable: true;
  note: string;
  routines: ExportedRoutine[];
}

// Export is a local file write, not an Alexa side mutation, but still follows the "every write
// needs --yes" rule so nothing touches disk by surprise. The file is alexactl's own versioned
// format (PortableRoutine), not Amazon's read shape. A routine the converter cannot write back
// faithfully is listed with `convertible: false` and the reason, and import refuses it.
export async function exportRoutines(ctx: CommandContext, filePath: string, flags: WriteFlags) {
  const decision = decideWrite(flags, OpKind.Write);
  if (!decision.proceed) {
    ctx.render.print({ applied: false, filePath, reason: SKIP_MESSAGES[decision.reason] });
    return { applied: false };
  }
  const routines = await ctx.gateway.listRoutines();
  const entries = routines.map((r): ExportedRoutine => {
    const converted = routineFromRead(r.raw);
    return converted.ok
      ? {
          convertible: true,
          sourceId: r.id,
          name: r.name ?? converted.routine.name,
          routine: converted.routine,
        }
      : { convertible: false, sourceId: r.id, name: r.name, reason: converted.reason };
  });
  const document: RoutinesExport = {
    format: ROUTINES_EXPORT_FORMAT,
    version: ROUTINES_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    importable: true,
    note:
      "alexactl routine format. The conversion to Amazon's write shape is proven by offline round " +
      "trip tests only: it has never been accepted by Amazon. Not a backup: an imported routine " +
      "gets a new id and is created DISABLED. Entries with convertible false cannot be imported.",
    routines: entries,
  };
  // 0600: routine definitions can name devices and spoken text.
  writePrivateFile(filePath, JSON.stringify(document, null, 2));
  const convertible = entries.filter((e) => e.convertible).length;
  ctx.render.print({
    applied: true,
    filePath,
    count: entries.length,
    convertible,
    notConvertible: entries.length - convertible,
    importable: true,
  });
  return { applied: true };
}

export interface RoutineFileOptions {
  // Selects one routine of a multi routine file by source id or name.
  routine?: string | undefined;
  allowSensitive?: boolean | undefined;
  allowDuplicate?: boolean | undefined;
}

function readRoutineFile(filePath: string, selector: string | undefined): PortableRoutine {
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (err) {
    throw new UsageError(`Cannot read ${filePath} as JSON: ${(err as Error).message}`);
  }
  const doc = routinesExportSchema.safeParse(parsed);
  if (!doc.success) {
    throw new UsageError(
      `${filePath} is not an ${ROUTINES_EXPORT_FORMAT} version ${ROUTINES_EXPORT_VERSION} file ` +
        "(write one with: alexactl routines export). Amazon's own routine JSON is not accepted.",
    );
  }
  const entries = doc.data.routines;
  const chosen = selector
    ? entries.filter((e) => e.sourceId === selector || e.name === selector)
    : entries;
  if (chosen.length !== 1) {
    const names = entries.map((e) => `${e.name ?? "(unnamed)"} [${e.sourceId}]`).join(", ");
    throw new UsageError(
      chosen.length === 0
        ? `No routine matches "${String(selector)}" in ${filePath}. It holds: ${names}`
        : `${filePath} holds ${chosen.length} routines; choose one with --routine <name or id>: ${names}`,
    );
  }
  const entry = chosen[0]!;
  if (!entry.convertible) {
    throw new UsageError(`Routine ${entry.sourceId} cannot be imported: ${entry.reason}`);
  }
  return entry.routine;
}

// EXPERIMENTAL: create on the non-v2 behaviors path, never run against a live account. The routine
// is always created DISABLED so it can be reviewed before it can fire. Refuses a routine with
// actions on locks, doors or security without --allow-sensitive, and a name that already exists
// without --allow-duplicate (create is never retried, so running twice would duplicate it).
export async function importRoutine(
  ctx: CommandContext,
  filePath: string,
  options: RoutineFileOptions = {},
) {
  const routine = { ...readRoutineFile(filePath, options.routine), status: RoutineStatus.Disabled };
  assertNotSensitive(routine, Boolean(options.allowSensitive));
  if (!options.allowDuplicate) {
    const existing = (await ctx.gateway.listRoutines()).find((r) => r.name === routine.name);
    if (existing) {
      throw new UsageError(
        `A routine named "${routine.name}" already exists (${existing.id}). Pass --allow-duplicate to create another.`,
      );
    }
  }
  const outcome = await ctx.gateway.saveRoutine({
    routine,
    allowSensitive: options.allowSensitive,
  });
  return printOutcome(ctx.render, outcome, { name: routine.name, status: routine.status });
}

// EXPERIMENTAL: full replace (PUT) on the non-v2 behaviors path, never run against a live account.
// The routine is snapshotted first. Test on a clone, never on an original you cannot recreate.
export async function editRoutine(
  ctx: CommandContext,
  routineId: string,
  filePath: string,
  options: RoutineFileOptions = {},
) {
  const routine = readRoutineFile(filePath, options.routine);
  assertNotSensitive(routine, Boolean(options.allowSensitive));
  await ctx.gateway.getRoutine(routineId); // UsageError when the target does not exist
  const outcome = await ctx.gateway.saveRoutine({
    id: routineId,
    routine,
    allowSensitive: options.allowSensitive,
  });
  return printOutcome(ctx.render, outcome, {
    routineId,
    name: routine.name,
    status: routine.status,
  });
}

// EXPERIMENTAL: DELETE on the non-v2 behaviors path. Destructive: needs --yes, snapshots the
// routine, and verifies by re-listing. Recreating from a snapshot gives a new id.
export async function deleteRoutine(ctx: CommandContext, routineId: string) {
  return printOutcome(ctx.render, await ctx.gateway.deleteRoutine(routineId), { routineId });
}

export async function triggerRoutine(
  ctx: CommandContext,
  routineIdOrName: string,
  deviceSerialOrName: string,
) {
  const routines = await ctx.gateway.listRoutines();
  const routine = routines.find((r) => r.id === routineIdOrName || r.name === routineIdOrName);
  if (!routine) throw new UsageError(`No routine found matching "${routineIdOrName}".`);
  const outcome = await ctx.gateway.triggerRoutine(routine.id, deviceSerialOrName);
  return printOutcome(ctx.render, outcome, { routineId: routine.id, deviceSerialOrName });
}
