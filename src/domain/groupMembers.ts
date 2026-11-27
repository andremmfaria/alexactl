import { UsageError } from "../utils/errors.js";
import { GroupMemberOperation, type Group, type GroupMemberChange } from "../utils/types.js";
import { isEndpointId } from "./deviceTarget.js";

export interface MemberPlan {
  operation: GroupMemberOperation;
  // What to send: the ids that actually change for ADD and REMOVE, the full final list for REPLACE.
  send: string[];
  added: string[];
  removed: string[];
  // Current members that stay (REPLACE only). Echo entries that are carried through show up here.
  kept: string[];
  // Nothing to do; the caller should not send a request.
  noop: boolean;
}

const unique = (ids: string[]): string[] => [...new Set(ids)];

function requireIds(ids: string[]): string[] {
  const clean = unique(ids.map((id) => id.trim()));
  if (clean.some((id) => id === "")) throw new UsageError("Member ids must not be empty.");
  return clean;
}

// Pure. Decides what a member change does to a group, from a fresh read of that group, and refuses
// the unsafe cases. Member ids are endpoint ids (amzn1.alexa.endpoint.*). A group can also hold
// entries that are not endpoint ids (Echo devices assigned to a room, sometimes a JSON string with
// dsn and deviceType); the tool never adds those, and never drops them without --allow-removal.
export function planMemberChange(current: Group, change: GroupMemberChange): MemberPlan {
  const requested = requireIds(change.members);
  const have = new Set(current.memberIds);

  if (change.operation === GroupMemberOperation.Add) {
    const bad = requested.filter((id) => !isEndpointId(id));
    if (bad.length > 0)
      throw new UsageError(`Not endpoint ids (amzn1.alexa.endpoint.*): ${bad.join(", ")}`);
    const added = requested.filter((id) => !have.has(id));
    return {
      operation: change.operation,
      send: added,
      added,
      removed: [],
      kept: [],
      noop: added.length === 0,
    };
  }

  if (change.operation === GroupMemberOperation.Remove) {
    const strangers = requested.filter((id) => !have.has(id));
    if (strangers.length > 0) {
      throw new UsageError(`Not a member of group ${current.id}: ${strangers.join(", ")}`);
    }
    const nonEndpoint = requested.filter((id) => !isEndpointId(id));
    if (nonEndpoint.length > 0) {
      throw new UsageError(
        `Refusing to REMOVE entries that are not endpoint ids (Echo devices in a room look like this): ${nonEndpoint.join(", ")}`,
      );
    }
    return {
      operation: change.operation,
      send: requested,
      added: [],
      removed: requested,
      kept: [],
      noop: requested.length === 0,
    };
  }

  // REPLACE. Every id must be an endpoint id, or an entry the group already holds (carried through).
  const bad = requested.filter((id) => !isEndpointId(id) && !have.has(id));
  if (bad.length > 0)
    throw new UsageError(`Not endpoint ids (amzn1.alexa.endpoint.*): ${bad.join(", ")}`);
  const next = new Set(requested);
  const removed = current.memberIds.filter((id) => !next.has(id));
  if (removed.length > 0 && !change.allowRemoval) {
    const echoLike = removed.filter((id) => !isEndpointId(id));
    throw new UsageError(
      `REPLACE would remove ${removed.length} current member(s) of ${current.id}: ${removed.join(", ")}.` +
        (echoLike.length > 0
          ? ` ${echoLike.length} of them are not endpoint ids (Echo devices in a room look like this); dropping them removes the Echo from the room.`
          : "") +
        " Include them in the new list, use ADD or REMOVE instead, or pass --allow-removal.",
    );
  }
  const added = requested.filter((id) => !have.has(id));
  return {
    operation: change.operation,
    send: requested,
    added,
    removed,
    kept: requested.filter((id) => have.has(id)),
    noop: added.length === 0 && removed.length === 0,
  };
}

// Pure. Compares a re-read group with what a change was meant to achieve. Returns the mismatch as
// text, or undefined when the group reflects the change. Membership is compared as a set.
export function membershipMismatch(
  group: Group | undefined,
  change: GroupMemberChange,
): string | undefined {
  if (!group) return "group not found";
  const have = new Set(group.memberIds);
  const wanted = unique(change.members);
  if (change.operation === GroupMemberOperation.Add) {
    const missing = wanted.filter((id) => !have.has(id));
    return missing.length > 0 ? `missing members: ${missing.join(", ")}` : undefined;
  }
  if (change.operation === GroupMemberOperation.Remove) {
    const still = wanted.filter((id) => have.has(id));
    return still.length > 0 ? `still members: ${still.join(", ")}` : undefined;
  }
  const missing = wanted.filter((id) => !have.has(id));
  const extra = group.memberIds.filter((id) => !wanted.includes(id));
  if (missing.length === 0 && extra.length === 0) return undefined;
  return [
    missing.length > 0 ? `missing members: ${missing.join(", ")}` : "",
    extra.length > 0 ? `unexpected members: ${extra.join(", ")}` : "",
  ]
    .filter(Boolean)
    .join("; ");
}
