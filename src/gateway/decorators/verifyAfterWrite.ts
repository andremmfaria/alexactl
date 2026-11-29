import { membershipMismatch } from "../../domain/groupMembers.js";
import { intercept } from "../intercept.js";
import {
  OPERATIONS,
  VerifyKind,
  type AlexaGateway,
  type GroupMemberChange,
  type OperationMeta,
  type OperationName,
  type RoutineDraft,
} from "../../utils/types.js";
import { VerificationFailedError } from "../../utils/errors.js";
import { defaultSleep } from "./retry.js";

export interface VerifyOptions {
  delayMs: number;
  sleep?: (ms: number) => Promise<void>;
}

// What a verifier found wrong, or undefined when the re-read matches the intended effect.
interface Finding {
  expected: string;
  observed: string;
}

// `result` is what the operation returned: a create reports the id it assigned there.
type Verifier = (
  gateway: AlexaGateway,
  op: OperationName,
  args: unknown[],
  result: unknown,
) => Promise<Finding | undefined>;

// A delete is verified by the id being gone from a fresh listing.
function stillPresent(id: string, present: string[]): Finding | undefined {
  return present.length > 0
    ? { expected: `${id} absent`, observed: `still present: ${present.join(", ")}` }
    : undefined;
}

const VERIFIERS: Record<VerifyKind, Verifier> = {
  [VerifyKind.DeviceAbsent]: async (gateway, _op, args) => {
    const id = String(args[0]);
    return stillPresent(
      id,
      (await gateway.listDevices()).filter((d) => d.id === id).map((d) => d.id),
    );
  },
  [VerifyKind.GroupAbsent]: async (gateway, _op, args) => {
    const id = String(args[0]);
    return stillPresent(
      id,
      (await gateway.listGroups()).filter((g) => g.id === id).map((g) => g.id),
    );
  },
  // Create: some group with that name holds every requested member. Member change: the re-read
  // group matches the change as a set. A success answer alone proves nothing here (a multi id
  // REMOVE has been seen to answer success while changing one member).
  [VerifyKind.GroupMembership]: async (gateway, op, args) => {
    const groups = await gateway.listGroups();
    if (op === "createGroup") {
      const name = String(args[0]);
      const members = args[1] as string[];
      const named = groups.filter((g) => g.name === name);
      const ok = named.some((g) => members.every((m) => g.memberIds.includes(m)));
      return ok
        ? undefined
        : {
            expected: `a group named "${name}" holding ${members.length} requested member(s)`,
            observed:
              named.length === 0
                ? "no group with that name"
                : `${named.length} group(s) with that name, none holding all requested members`,
          };
    }
    const id = String(args[0]);
    const change = args[1] as GroupMemberChange;
    const mismatch = membershipMismatch(
      groups.find((g) => g.id === id),
      change,
    );
    return mismatch
      ? {
          expected: `${change.operation} ${change.members.length} member(s) of ${id}`,
          observed: mismatch,
        }
      : undefined;
  },
  // Create: the id the server returned is listed with the intended name. Edit: the routine is listed
  // with the intended name and status. A 200 from the write proves neither.
  [VerifyKind.RoutineSaved]: async (gateway, _op, args, result) => {
    const draft = args[0] as RoutineDraft;
    const outcome = result as { result?: { automationId?: string } };
    const id = draft.id ?? outcome.result?.automationId;
    if (!id) return { expected: "a routine id to check", observed: "the write returned none" };
    const found = (await gateway.listRoutines()).find((r) => r.id === id);
    if (!found) return { expected: `routine ${id} listed`, observed: "not in the routine list" };
    const mismatches = [
      found.name === draft.routine.name
        ? ""
        : `name is "${String(found.name)}", wanted "${draft.routine.name}"`,
      found.status === undefined || found.status === draft.routine.status
        ? ""
        : `status is ${found.status}, wanted ${draft.routine.status}`,
    ].filter(Boolean);
    return mismatches.length > 0
      ? {
          expected: `routine ${id} with the intended name and status`,
          observed: mismatches.join("; "),
        }
      : undefined;
  },
  [VerifyKind.RoutineAbsent]: async (gateway, _op, args) => {
    const id = String(args[0]);
    return stillPresent(
      id,
      (await gateway.listRoutines()).filter((r) => r.id === id).map((r) => r.id),
    );
  },
  [VerifyKind.NotificationAbsent]: async (gateway, _op, args) => {
    const id = String(args[0]);
    return stillPresent(
      id,
      (await gateway.listAlarmsAndTimers()).filter((n) => n.id === id).map((n) => n.id),
    );
  },
};

// A 200 or `{"success":true}` is not evidence. After a verified operation reports applied, re-read
// through the inner layers (so reads are retried and rate limited) and require the intended effect,
// once now and once after a delay because Amazon has been seen restoring deleted devices. A
// failure is reported as VerificationFailedError, never as an applied write.
export function withVerifyAfterDelete(gateway: AlexaGateway, options: VerifyOptions): AlexaGateway {
  const sleep = options.sleep ?? defaultSleep;
  return intercept(gateway, async (op, args, next) => {
    const result = await next();
    const meta: OperationMeta = OPERATIONS[op];
    const verify = meta.verify;
    const applied = (result as { applied?: boolean } | undefined)?.applied;
    if (!verify || applied !== true) return result;

    const check = async (): Promise<void> => {
      const finding = await VERIFIERS[verify](gateway, op, args, result);
      if (finding) throw new VerificationFailedError(op, finding.expected, finding.observed);
    };
    await check();
    if (options.delayMs > 0) await sleep(options.delayMs);
    await check();
    return result;
  });
}
