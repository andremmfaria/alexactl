import { isEndpointId } from "../../domain/deviceTarget.js";
import { planMemberChange } from "../../domain/groupMembers.js";
import { AlexaError, UsageError, errorMessage } from "../../utils/errors.js";
import {
  GroupMemberOperation,
  GroupSource,
  type Group,
  type GroupMemberChange,
  type OperationName,
  type PlannedRequest,
  type RawResult,
  type Transport,
  type TransportRequest,
  type WriteOutcome,
} from "../../utils/types.js";
import {
  CREATE_GROUP_MUTATION,
  DELETE_GROUP_MUTATION,
  FORGET_ENDPOINT_MUTATION,
  UPDATE_GROUP_MUTATION,
  buildGraphqlRequest,
  parseForgetEndpoint,
  parseGroupMutation,
} from "../wire/graphqlMutations.js";

const done: WriteOutcome<void> = { applied: true, result: undefined };

const forgetRequest = (id: string) =>
  buildGraphqlRequest(FORGET_ENDPOINT_MUTATION, { input: { endpointId: id } });

const createRequest = (name: string, members: string[]) =>
  buildGraphqlRequest(CREATE_GROUP_MUTATION, {
    in: { friendlyName: name, memberDeviceIds: [...members] },
  });

const updateRequest = (groupId: string, members: string[], operation: GroupMemberOperation) =>
  buildGraphqlRequest(UPDATE_GROUP_MUTATION, {
    in: {
      deviceGroupId: groupId,
      memberDeviceIds: [...members],
      memberDeviceIdsUpdateOperation: operation,
    },
  });

const deleteRequest = (groupId: string) =>
  buildGraphqlRequest(DELETE_GROUP_MUTATION, { in: { deviceGroupId: groupId } });

// ADD and REMOVE go one id per call, REPLACE is a single call. See GroupMemberOperation.
function updateRequests(groupId: string, change: GroupMemberChange): TransportRequest[] {
  return change.operation === GroupMemberOperation.Replace
    ? [updateRequest(groupId, change.members, change.operation)]
    : change.members.map((id) => updateRequest(groupId, [id], change.operation));
}

// GraphQL writes against /nexus/v1/graphql. EXPERIMENTAL: request shapes come from other projects'
// source and have never been run against Amazon from here. Depends on the Transport port only.
// There is deliberately no phoenix REST fallback: a second destructive path that can answer
// success without effect is worse than a failure.
export class GraphqlAdapter {
  // `readGroups` is a fresh read used to re-check a member change against the live group.
  constructor(
    private readonly transport: Transport,
    private readonly readGroups: () => Promise<Group[]>,
  ) {}

  // The id must be the endpoint id (amzn1.alexa.endpoint.*), not the applianceId. A mutation that
  // answers HTTP 200 with an `errors` list, or does not echo the endpoint id, is a failure.
  async forgetEndpoint(id: string): Promise<WriteOutcome<void>> {
    if (!isEndpointId(id)) {
      throw new UsageError(
        `forgetEndpoint needs an endpoint id (amzn1.alexa.endpoint.*), got "${id}".`,
      );
    }
    parseForgetEndpoint(await this.transport.request(forgetRequest(id)), id);
    return done;
  }

  async createGroup(name: string, members: string[]): Promise<WriteOutcome<RawResult>> {
    if (name.trim() === "") throw new UsageError("A group needs a name.");
    if (members.length === 0) throw new UsageError("A group needs at least one member.");
    const bad = members.filter((id) => !isEndpointId(id));
    if (bad.length > 0) {
      throw new UsageError(
        `Group members must be endpoint ids (amzn1.alexa.endpoint.*): ${bad.join(", ")}`,
      );
    }
    const raw = await this.transport.request(createRequest(name, members));
    return { applied: true, result: parseGroupMutation(raw, "createDeviceGroup") };
  }

  // The change is re-checked against a fresh read of the group (same rules as the command), so a
  // caller that skipped the command layer still cannot drop a member silently. Calls are not
  // retried; a failure half way reports how far it got.
  async setGroupMembers(id: string, change: GroupMemberChange): Promise<WriteOutcome<RawResult>> {
    const current = (await this.readGroups()).find((g) => g.id === id);
    if (!current) throw new UsageError(`No group found with id "${id}"; nothing changed.`);
    if (current.source !== GroupSource.Graphql) {
      throw new UsageError(
        `Group ${id} was read from the legacy phoenix route, whose members are applianceIds, not endpoint ids; refusing to change it.`,
      );
    }
    const plan = planMemberChange(current, change);
    if (plan.noop) return { applied: true, result: { calls: 0, note: "no change needed" } };

    const requests = updateRequests(id, { ...change, members: plan.send });
    const results: unknown[] = [];
    for (const [index, request] of requests.entries()) {
      try {
        results.push(
          parseGroupMutation(await this.transport.request(request), "updateDeviceGroup"),
        );
      } catch (err) {
        if (requests.length === 1) throw err;
        throw new AlexaError(
          `${change.operation} stopped after ${index} of ${requests.length} calls (${plan.send.slice(0, index).join(", ") || "none"} applied): ${errorMessage(err)}`,
          {
            ...(err instanceof AlexaError ? { code: err.code } : {}),
            cause: err,
            hint: 'Check the group with "alexactl groups list" before running anything again.',
          },
        );
      }
    }
    return { applied: true, result: { calls: results.length, last: results.at(-1) } };
  }

  async deleteGroup(id: string): Promise<WriteOutcome<void>> {
    if (id.trim() === "") throw new UsageError("A group id is required.");
    parseGroupMutation(await this.transport.request(deleteRequest(id)), "deleteDeviceGroup");
    return done;
  }

  // Pure description of the requests a write would send (printed before --yes).
  plan(op: OperationName, args: unknown[]): PlannedRequest[] {
    const planned = (req: TransportRequest): PlannedRequest => ({
      method: req.method,
      path: req.path,
      ...(req.body === undefined ? {} : { data: req.body }),
      experimental: true,
    });
    switch (op) {
      case "forgetEndpoint":
        return [planned(forgetRequest(String(args[0])))];
      case "createGroup":
        return [planned(createRequest(String(args[0]), args[1] as string[]))];
      case "setGroupMembers":
        return updateRequests(String(args[0]), args[1] as GroupMemberChange).map(planned);
      case "deleteGroup":
        return [planned(deleteRequest(String(args[0])))];
      default:
        return [];
    }
  }
}
