import { intercept } from "../intercept.js";
import {
  OPERATIONS,
  OpKind,
  SkipReason,
  type AlexaGateway,
  type Planner,
  type WriteFlags,
} from "../../utils/types.js";

export type WriteDecision = { proceed: true } | { proceed: false; reason: SkipReason };

// Single choke point for "every write supports --dry-run and refuses destructive ops without
// --yes". Nothing but a read proceeds without --yes: `dryRun: false` is NOT consent, so a caller
// that passes it without --yes still gets a skipped outcome. An explicit --dry-run beats --yes.
// Also used for local file writes (routines export).
export function decideWrite(flags: WriteFlags, kind: OpKind, target?: string): WriteDecision {
  if (kind === OpKind.Read) return { proceed: true };
  if (!flags.yes) {
    return {
      proceed: false,
      reason: kind === OpKind.Destructive ? SkipReason.DestructiveNeedsYes : SkipReason.DryRun,
    };
  }
  if (flags.dryRun === true) return { proceed: false, reason: SkipReason.DryRun };
  // A destructive operation also needs the exact target id typed back. No target given, no go.
  if (kind === OpKind.Destructive && (target === undefined || flags.confirm !== target)) {
    return { proceed: false, reason: SkipReason.DestructiveNeedsConfirm };
  }
  return { proceed: true };
}

export function withDryRunGuard(
  gateway: AlexaGateway,
  flags: WriteFlags,
  plan?: Planner,
): AlexaGateway {
  return intercept(gateway, async (op, args, next) => {
    const decision = decideWrite(flags, OPERATIONS[op].kind, String(args[0]));
    if (decision.proceed) return next();
    return { applied: false, reason: decision.reason, preview: plan ? plan(op, args) : [] };
  });
}
