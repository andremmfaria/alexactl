import {
  CustomerSmartHomeDocument,
  DevicesChannelGetEndpointStateDocument,
  ListEndpointsDocument,
} from "../generated/graphql/graphql.js";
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

export interface EndpointSummary {
  readonly id: string;
  readonly friendlyName?: string;
  readonly primaryCategory?: string;
  readonly enablement?: string;
  /** The endpoint object exactly as received, for fields the summary does not lift. */
  readonly raw: Rec;
}

export type EndpointLookup =
  | { readonly id: string; readonly status: "present"; readonly endpoint: EndpointSummary }
  /** The answer was clean, complete in shape, and does not contain the id. */
  | { readonly id: string; readonly status: "absent" }
  /** The answer held entries without a usable id, so a missing id proves nothing. */
  | { readonly id: string; readonly status: "unknown" };

const primaryOf = (e: Rec): string | undefined => {
  const dc = e["displayCategories"];
  const p = isRec(dc) ? dc["primary"] : undefined;
  const first = asList(p)?.[0];
  return isRec(first) ? text(first["value"]) : undefined;
};

const summarize = (e: Rec, id: string): EndpointSummary => {
  const friendlyName = nameText(e["friendlyNameObject"]);
  const primaryCategory = primaryOf(e);
  const enablement = text(e["enablement"]);
  return {
    id,
    ...(friendlyName !== undefined ? { friendlyName } : {}),
    ...(primaryCategory !== undefined ? { primaryCategory } : {}),
    ...(enablement !== undefined ? { enablement } : {}),
    raw: e,
  };
};

/**
 * Looks up endpoints by id. The seeded `listEndpoints` document has no id filter, so this reads
 * the list once and matches client side. `absent` needs a non-null `listEndpoints` node, a list
 * under `endpoints`, and every entry carrying a string id; anything less is `unknown` per id.
 * A GraphQL error, null node or malformed envelope makes the whole read `unknown`.
 */
export async function listEndpoints(
  client: GraphqlClient,
  ids: readonly string[],
): Promise<ReadResult<{ readonly results: readonly EndpointLookup[] }>> {
  const r = await client.run(ListEndpointsDocument);
  if (r.status === "error") return unknownFromError(r.error);
  const node: unknown = r.data.listEndpoints;
  if (node === null || node === undefined) {
    return unknownRead("null", "listEndpoints node is null");
  }
  if (!isRec(node)) return unknownRead("malformed", "listEndpoints node is not an object");
  const list = node["endpoints"] === null ? undefined : asList(node["endpoints"]);
  if (list === undefined) return unknownRead("incomplete", "listEndpoints has no endpoints list");
  const byId = new Map<string, Rec>();
  let unusable = false;
  for (const item of list) {
    const id = isRec(item) ? text(item["id"]) : undefined;
    if (id === undefined || id === "" || !isRec(item)) unusable = true;
    else byId.set(id, item);
  }
  const results = ids.map((id): EndpointLookup => {
    const hit = byId.get(id);
    if (hit) return { id, status: "present", endpoint: summarize(hit, id) };
    return unusable ? { id, status: "unknown" } : { id, status: "absent" };
  });
  return { status: "ok", results };
}

export interface FeatureProperty {
  /** Property `type` as received. Unknown strings are kept, never dropped. */
  readonly type?: string;
  readonly name?: string;
  /** The property object exactly as received, including fields of unmodeled types. */
  readonly raw: Rec;
}

export interface EndpointFeature {
  readonly name?: string;
  readonly instance?: string;
  readonly properties: readonly FeatureProperty[];
}

export interface EndpointState {
  readonly id: string;
  readonly enablement?: string;
  readonly features: readonly EndpointFeature[];
}

/**
 * Reads `endpoint(id:)` state. A null node is `unknown` (never `absent`: the node alone cannot
 * tell a missing endpoint from a denied or failed read, plan line 344). A node without a features
 * list, or with a different id than asked, is also `unknown`.
 */
export async function endpointState(
  client: GraphqlClient,
  endpointId: string,
  latencyTolerance?: string,
): Promise<ReadResult<{ readonly endpoint: EndpointState }>> {
  const r = await client.run(DevicesChannelGetEndpointStateDocument, {
    endpointId,
    ...(latencyTolerance !== undefined ? { latencyTolerance } : {}),
  });
  if (r.status === "error") return unknownFromError(r.error);
  const node: unknown = r.data.endpoint;
  if (node === null || node === undefined) return unknownRead("null", "endpoint node is null");
  if (!isRec(node)) return unknownRead("malformed", "endpoint node is not an object");
  if (node["id"] !== endpointId) return unknownRead("malformed", "endpoint id does not match");
  const rawFeatures = node["features"];
  const features =
    rawFeatures === null || rawFeatures === undefined ? undefined : asList(rawFeatures);
  if (features === undefined) return unknownRead("incomplete", "endpoint has no features list");
  const out: EndpointFeature[] = [];
  for (const f of features) {
    if (!isRec(f)) return unknownRead("malformed", "feature entry is not an object");
    const props =
      f["properties"] === null || f["properties"] === undefined ? [] : asList(f["properties"]);
    if (props === undefined) return unknownRead("malformed", "feature properties are not a list");
    const properties: FeatureProperty[] = [];
    for (const p of props) {
      if (!isRec(p)) return unknownRead("malformed", "feature property is not an object");
      const type = text(p["type"]);
      const name = text(p["name"]);
      properties.push({
        ...(type !== undefined ? { type } : {}),
        ...(name !== undefined ? { name } : {}),
        raw: p,
      });
    }
    const name = text(f["name"]);
    const instance = text(f["instance"]);
    out.push({
      ...(name !== undefined ? { name } : {}),
      ...(instance !== undefined ? { instance } : {}),
      properties,
    });
  }
  const enablement = text(node["enablement"]);
  return {
    status: "ok",
    endpoint: {
      id: endpointId,
      ...(enablement !== undefined ? { enablement } : {}),
      features: out,
    },
  };
}

export interface SmartHomeItem {
  readonly id: string;
  readonly endpointId?: string;
  readonly friendlyName?: string;
  readonly raw: Rec;
}

/** `CustomerSmartHome`: all endpoints with pagination disabled. A null `endpoints` or `items` is `unknown`. */
export async function customerSmartHome(
  client: GraphqlClient,
): Promise<ReadResult<{ readonly items: readonly SmartHomeItem[] }>> {
  const r = await client.run(CustomerSmartHomeDocument);
  if (r.status === "error") return unknownFromError(r.error);
  const node: unknown = r.data.endpoints;
  if (node === null || node === undefined) return unknownRead("null", "endpoints node is null");
  if (!isRec(node)) return unknownRead("malformed", "endpoints node is not an object");
  const list = node["items"] === null ? undefined : asList(node["items"]);
  if (list === undefined) return unknownRead("incomplete", "endpoints has no items list");
  const items: SmartHomeItem[] = [];
  for (const it of list) {
    const id = isRec(it) ? (text(it["id"]) ?? text(it["endpointId"])) : undefined;
    if (!isRec(it) || id === undefined || id === "") {
      return unknownRead("malformed", "endpoint item without an id");
    }
    const endpointId = text(it["endpointId"]);
    const friendlyName = nameText(it["friendlyNameObject"]) ?? text(it["friendlyName"]);
    items.push({
      id,
      ...(endpointId !== undefined ? { endpointId } : {}),
      ...(friendlyName !== undefined ? { friendlyName } : {}),
      raw: it,
    });
  }
  return { status: "ok", items };
}
