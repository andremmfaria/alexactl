import { z } from "zod";
import { ResponseShapeError } from "../../utils/errors.js";
import { GroupSource, type Group } from "../../utils/types.js";

// ---- GraphQL listDeviceGroups (current surface; read shape confirmed against one real account) ----
// Real response (7 groups): { data: { listDeviceGroups: { deviceGroups: [ { id, friendlyName: { value:
// { text } }, memberDevices: { items: [ { id } ] }, childDeviceGroups: [] } ] } }, extensions: {
// requestID, duration } }. Member ids were endpoint ids. See tests/support/fixtures/recorded.

// Query text from the research notes (cli-anything-alexa groups.py); read only.
export const LIST_DEVICE_GROUPS_QUERY =
  "query { listDeviceGroups(listDeviceGroupsInput:{}) { deviceGroups { id friendlyName{ value{ text } } memberDevices{ items{ id } } childDeviceGroups{ id } } } }";

const graphqlGroupSchema = z.looseObject({
  id: z.string().min(1),
  friendlyName: z
    .looseObject({ value: z.looseObject({ text: z.string().nullish() }).nullish() })
    .nullish(),
  memberDevices: z
    .looseObject({ items: z.array(z.looseObject({ id: z.string() })).nullish() })
    .nullish(),
});

// GraphQL answers HTTP 200 with an `errors` list on failure, so that is checked first.
export const graphqlGroupsResponseSchema = z.looseObject({
  errors: z.array(z.unknown()).nullish(),
  data: z.looseObject({
    listDeviceGroups: z.looseObject({ deviceGroups: z.array(graphqlGroupSchema) }),
  }),
});

export function parseGraphqlGroups(raw: unknown, endpoint: string): Group[] {
  const parsed = graphqlGroupsResponseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ResponseShapeError(
      endpoint,
      "expected data.listDeviceGroups.deviceGroups",
      parsed.error,
    );
  }
  if (parsed.data.errors && parsed.data.errors.length > 0) {
    throw new ResponseShapeError(endpoint, "GraphQL response carried an errors list");
  }
  return parsed.data.data.listDeviceGroups.deviceGroups.map((g): Group => ({
    id: g.id,
    name: g.friendlyName?.value?.text ?? undefined,
    // Members are endpoint ids; Echo members can be non-endpoint ids and are kept verbatim.
    memberIds: (g.memberDevices?.items ?? []).map((m) => m.id),
    source: GroupSource.Graphql,
  }));
}

// ---- legacy GET /api/phoenix/group (being retired; read fallback only) ----

const legacyGroupSchema = z.looseObject({
  groupId: z.string().nullish(),
  id: z.string().nullish(),
  name: z.string().nullish(),
  applianceIds: z.array(z.string()).nullish(),
  deviceIds: z.array(z.string()).nullish(),
});
export const legacyGroupsSchema = z.array(legacyGroupSchema);

export function parseLegacyGroups(raw: unknown, endpoint: string): Group[] {
  const parsed = legacyGroupsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ResponseShapeError(endpoint, "expected a list of groups", parsed.error);
  }
  return parsed.data.map((g, index): Group => {
    const id = g.groupId || g.id;
    if (!id) throw new ResponseShapeError(endpoint, `group #${index} has no id`);
    return {
      id,
      name: g.name ?? undefined,
      memberIds: g.applianceIds ?? g.deviceIds ?? [],
      source: GroupSource.PhoenixLegacy,
    };
  });
}
