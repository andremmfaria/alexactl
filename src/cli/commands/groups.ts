import { compileFilter, groupRecord } from "../../domain/filter.js";
import { isEndpointId } from "../../domain/deviceTarget.js";
import { planMemberChange } from "../../domain/groupMembers.js";
import { UsageError } from "../../utils/errors.js";
import { GroupMemberOperation, type Device, type GroupMemberChange } from "../../utils/types.js";
import { printOutcome, type CommandContext } from "../render.js";

export async function listGroups({ gateway, render }: CommandContext, filterExpression?: string) {
  const filter = filterExpression === undefined ? undefined : compileFilter(filterExpression);
  const all = await gateway.listGroups();
  const result = (filter ? all.filter((g) => filter.matches(groupRecord(g))) : all).map((g) => ({
    id: g.id,
    name: g.name,
    memberIds: g.memberIds,
    source: g.source,
  }));
  render.print(result, (data, line) => {
    if (data.length === 0) return line("No groups.");
    render.table(
      [
        { header: "id", value: (g) => g.id },
        { header: "name", value: (g) => g.name },
        { header: "members", value: (g) => g.memberIds.length },
        {
          header: "source",
          value: (g) => (g.source === "phoenix-legacy" ? "legacy phoenix" : g.source),
        },
      ],
      data,
    );
  });
  return result;
}

// New members must be endpoint ids that a fresh read of the account knows. An id that is not
// recognised is not sent: the server answers success and silently does nothing for those.
function requireKnownEndpoints(devices: Device[], ids: string[], carried: string[] = []): void {
  const known = new Set(devices.map((d) => d.id));
  const unknown = ids.filter((id) => !known.has(id) && !carried.includes(id));
  if (unknown.length > 0) {
    throw new UsageError(
      `Not known endpoint ids (use the ids "alexactl inventory" prints): ${unknown.join(", ")}`,
    );
  }
}

// EXPERIMENTAL: GraphQL createDeviceGroup, never run against a live account. deviceIds are endpoint
// ids, sent as a real array.
export async function createGroup(ctx: CommandContext, name: string, deviceIds: string[]) {
  const members = [...new Set(deviceIds.map((id) => id.trim()).filter(Boolean))];
  if (members.length === 0) throw new UsageError("Give at least one endpoint id.");
  const bad = members.filter((id) => !isEndpointId(id));
  if (bad.length > 0) {
    throw new UsageError(
      `Group members must be endpoint ids (amzn1.alexa.endpoint.*): ${bad.join(", ")}`,
    );
  }
  requireKnownEndpoints(await ctx.gateway.listDevices(), members);
  return printOutcome(ctx.render, await ctx.gateway.createGroup(name, members), { name, members });
}

export interface SetMembersOptions {
  operation?: GroupMemberOperation | undefined;
  allowRemoval?: boolean | undefined;
}

// EXPERIMENTAL: GraphQL updateDeviceGroup, never run against a live account. The default is ADD.
// REPLACE exists only on request and drops nothing without --allow-removal. The change is planned
// against a fresh read of the group first, so the dry run shows exactly what would be added,
// removed and kept.
export async function setGroupMembers(
  ctx: CommandContext,
  groupId: string,
  deviceIds: string[],
  options: SetMembersOptions = {},
) {
  const group = (await ctx.gateway.listGroups()).find((g) => g.id === groupId);
  if (!group) throw new UsageError(`No group found with id "${groupId}".`);
  const change: GroupMemberChange = {
    operation: options.operation ?? GroupMemberOperation.Add,
    members: deviceIds,
    allowRemoval: options.allowRemoval,
  };
  const plan = planMemberChange(group, change);
  if (change.operation !== GroupMemberOperation.Remove) {
    requireKnownEndpoints(await ctx.gateway.listDevices(), plan.send, group.memberIds);
  }
  const summary = {
    groupId,
    operation: plan.operation,
    added: plan.added,
    removed: plan.removed,
    ...(plan.kept.length > 0 ? { kept: plan.kept } : {}),
  };
  if (plan.noop) {
    ctx.render.print({ applied: false, ...summary, reason: "Nothing to change." });
    return { applied: false };
  }
  const outcome = await ctx.gateway.setGroupMembers(groupId, { ...change, members: plan.send });
  return printOutcome(ctx.render, outcome, summary);
}

// EXPERIMENTAL: GraphQL deleteDeviceGroup. Destructive: needs --yes, and the group is snapshotted
// and re-read afterwards.
export async function deleteGroup(ctx: CommandContext, groupId: string) {
  return printOutcome(ctx.render, await ctx.gateway.deleteGroup(groupId), { groupId });
}
