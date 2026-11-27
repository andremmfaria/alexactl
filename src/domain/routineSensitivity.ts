import { UsageError } from "../utils/errors.js";
import type { PortableRoutine } from "../utils/types.js";
import { actionsOf } from "./routineNodes.js";

// Words that suggest an action on a lock, a door or a security device. A keyword scan over the
// action type and its payload text is crude on purpose: it errs towards refusing, and the operator
// can override it with --allow-sensitive after reading what the routine does.
const SENSITIVE =
  /\b(un)?lock(s|ed|ing)?\b|lockcontroller|\bdoor\w*|\bgarage\b|\bgate\b|security|\bdisarm\w*|\barm(ed|ing)?\b|\bsiren\b|\bcamera\b/i;

// Pure. One line per action that looks sensitive, empty when none does.
export function findSensitiveActions(routine: PortableRoutine): string[] {
  const found: string[] = [];
  for (const action of actionsOf(routine.sequence)) {
    const match = SENSITIVE.exec(`${action.type} ${JSON.stringify(action.operationPayload)}`);
    if (match) found.push(`${action.type} (matched "${match[0]}")`);
  }
  return found;
}

export function assertNotSensitive(routine: PortableRoutine, allowSensitive: boolean): void {
  if (allowSensitive) return;
  const found = findSensitiveActions(routine);
  if (found.length === 0) return;
  throw new UsageError(
    `Routine "${routine.name}" has action(s) that look like they touch locks, doors or security: ${found.join("; ")}. ` +
      "Refusing. Read the routine, then pass --allow-sensitive if you really mean it.",
  );
}
