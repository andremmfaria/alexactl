import fs from "node:fs";
import path from "node:path";
import { intercept } from "../intercept.js";
import { VerificationFailedError, errorMessage, UsageError } from "../../utils/errors.js";
import { OPERATIONS, OpKind, type OperationName } from "../../utils/types.js";
import type { AlexaGateway } from "../../utils/types.js";
import { AlexaError } from "../../utils/errors.js";

export interface AuditOptions {
  // JSONL file under the config dir. Created 0600 (directory 0700); only ever appended to.
  file: string;
  now?: () => Date;
  // A failed audit write must not turn an applied change into an error, so it is reported here.
  onError?: (message: string) => void;
}

export const AUDIT_FORMAT = "alexactl-audit";

// What identifies the change, never what authorizes it. Ids, names and counts only: no spoken
// text, no routine bodies, nothing from the session.
function describe(op: OperationName, args: unknown[]): Record<string, unknown> {
  const first = args[0];
  const out: Record<string, unknown> = {};
  if (typeof first === "string") out["target"] = first;
  if (typeof first === "object" && first !== null) {
    const draft = first as { id?: string; routine?: { name?: string } };
    out["target"] = draft.id ?? "new";
    if (draft.routine?.name) out["name"] = draft.routine.name;
  }
  if (op === "createGroup") {
    out["name"] = first;
    delete out["target"];
    out["members"] = args[1];
  }
  if (op === "setGroupMembers") {
    const change = args[1] as { operation?: string; members?: string[] };
    out["change"] = change.operation;
    out["members"] = change.members;
  }
  return out;
}

// Append-only record of writes that were sent. A skipped write (dry run, missing --yes or
// --confirm) writes nothing. `applied` means the write and its verification passed;
// `verification_failed` means the write was sent but the re-read disagreed; `error` means it
// failed in a way that leaves the outcome unknown (the operator must check with a list command).
// A usage refusal is not logged: nothing was sent.
export function withAuditLog(gateway: AlexaGateway, options: AuditOptions): AlexaGateway {
  const now = options.now ?? (() => new Date());
  const record = (op: OperationName, args: unknown[], outcome: string, error?: string) => {
    const entry = {
      format: AUDIT_FORMAT,
      at: now().toISOString(),
      operation: op,
      ...describe(op, args),
      outcome,
      ...(error ? { error } : {}),
    };
    try {
      fs.mkdirSync(path.dirname(options.file), { recursive: true, mode: 0o700 });
      fs.appendFileSync(options.file, JSON.stringify(entry) + "\n", { mode: 0o600 });
    } catch (err) {
      options.onError?.(`could not append to the audit log ${options.file}: ${errorMessage(err)}`);
    }
  };
  return intercept(gateway, async (op, args, next) => {
    if (OPERATIONS[op].kind === OpKind.Read) return next();
    try {
      const result = await next();
      if ((result as { applied?: boolean } | undefined)?.applied === true) {
        record(op, args, "applied");
      }
      return result;
    } catch (err) {
      if (err instanceof VerificationFailedError) {
        record(op, args, "verification_failed", err.message);
      } else if (!(err instanceof UsageError)) {
        record(op, args, "error", err instanceof AlexaError ? err.code : "UNKNOWN");
      }
      throw err;
    }
  });
}
