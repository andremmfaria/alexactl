import { ListDeviceGroupsDocument } from "../generated/graphql/graphql.js";
import type { GraphqlClient } from "../runtime/graphql.js";
import {
  asList,
  isRec,
  nameText,
  text,
  unknownFromError,
  unknownRead,
  type ReadResult,
  type Rec,
} from "./result.js";

export interface GroupMember {
  readonly id: string;
  readonly endpointId?: string;
  readonly raw: Rec;
}

export interface DeviceGroup {
  readonly id: string;
  readonly name?: string;
  readonly members: readonly GroupMember[];
  readonly childGroupIds: readonly string[];
  readonly raw: Rec;
}

/**
 * `listDeviceGroups`, one page. The answer counts as complete only when `completeResult` is true
 * and no `nextToken` is present; otherwise it is `unknown`, so a short list is never read as the
 * whole account. A null node, null `deviceGroups` or a group without an id is `unknown` as well.
 */
export async function listDeviceGroups(
  client: GraphqlClient,
  input: Record<string, unknown> = {},
): Promise<ReadResult<{ readonly groups: readonly DeviceGroup[] }>> {
  const r = await client.run(ListDeviceGroupsDocument, { input });
  if (r.status === "error") return unknownFromError(r.error);
  const node: unknown = r.data.listDeviceGroups;
  if (node === null || node === undefined)
    return unknownRead("null", "listDeviceGroups node is null");
  if (!isRec(node)) return unknownRead("malformed", "listDeviceGroups node is not an object");
  const rawGroups = node["deviceGroups"];
  const list = rawGroups === null || rawGroups === undefined ? undefined : asList(rawGroups);
  if (list === undefined)
    return unknownRead("incomplete", "listDeviceGroups has no deviceGroups list");
  const page = node["paginationInfo"];
  const nextToken = isRec(page) ? page["nextToken"] : undefined;
  if (node["completeResult"] !== true || (nextToken !== undefined && nextToken !== null)) {
    return unknownRead("incomplete", "listDeviceGroups result is not marked complete");
  }
  const groups: DeviceGroup[] = [];
  for (const g of list) {
    const id = isRec(g) ? text(g["id"]) : undefined;
    if (!isRec(g) || id === undefined || id === "") {
      return unknownRead("malformed", "device group without an id");
    }
    const md = g["memberDevices"];
    const rawItems = isRec(md) ? md["items"] : undefined;
    const items = rawItems === null || rawItems === undefined ? [] : asList(rawItems);
    if (items === undefined) return unknownRead("malformed", "member items are not a list");
    const members: GroupMember[] = [];
    for (const m of items) {
      const mid = isRec(m) ? text(m["id"]) : undefined;
      if (!isRec(m) || mid === undefined || mid === "") {
        return unknownRead("malformed", "group member without an id");
      }
      const endpointId = text(m["endpointId"]);
      members.push({ id: mid, ...(endpointId !== undefined ? { endpointId } : {}), raw: m });
    }
    const childGroupIds = (asList(g["childDeviceGroups"]) ?? []).flatMap((c) =>
      isRec(c) && typeof c["id"] === "string" ? [c["id"]] : [],
    );
    const name = nameText(g["friendlyName"]);
    groups.push({ id, ...(name !== undefined ? { name } : {}), members, childGroupIds, raw: g });
  }
  return { status: "ok", groups };
}
