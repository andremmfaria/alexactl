import { z } from "zod";
import { ResponseShapeError } from "../../utils/errors.js";
import { Reachability, type Device } from "../../utils/types.js";

// Wire schema for items of alexa-remote2's getSmarthomeDevicesV2, which unwraps
// data.endpoints.items of the /nexus/v1/graphql endpoints query into a FLAT list. (The older
// getSmarthomeDevices wraps the same items into a nested locationDetails object, which is why
// treating its result as an array always produced an empty inventory.)
//
// Tolerant on purpose: unknown keys pass, only `id` is required, so benign additions are fine and
// structural drift becomes a ResponseShapeError at this boundary.
//
// `reachability` is NOT part of the library's query. The shape below is an UNVERIFIED guess kept
// optional so a future query that returns it is mapped; today every endpoint maps to "unknown".
const nullishString = z.string().nullish();

export const endpointItemSchema = z.looseObject({
  id: z.string().min(1),
  friendlyName: nullishString,
  enablement: nullishString,
  manufacturer: nullishString,
  model: nullishString,
  displayCategories: z
    .looseObject({ primary: z.looseObject({ value: nullishString }).nullish() })
    .nullish(),
  legacyIdentifiers: z.looseObject({ dmsIdentifier: z.unknown() }).nullish(),
  legacyAppliance: z
    .looseObject({
      applianceId: nullishString,
      friendlyName: nullishString,
      friendlyDescription: nullishString,
      manufacturerName: nullishString,
      modelName: nullishString,
      connectedVia: nullishString,
      applianceTypes: z.array(z.string()).nullish(),
    })
    .nullish(),
  reachability: z.looseObject({ reachable: z.boolean().nullish() }).nullish(),
});
export type EndpointItem = z.infer<typeof endpointItemSchema>;

export const endpointItemsSchema = z.array(endpointItemSchema);

const orUndefined = (value: string | null | undefined): string | undefined =>
  value === null || value === undefined || value === "" ? undefined : value;

function reachabilityOf(item: EndpointItem): Reachability {
  const reachable = item.reachability?.reachable;
  if (reachable === true) return Reachability.Online;
  if (reachable === false) return Reachability.Offline;
  return Reachability.Unknown;
}

export function mapEndpoint(item: EndpointItem): Device {
  const appliance = item.legacyAppliance;
  const types = appliance?.applianceTypes;
  return {
    kind: "smarthome",
    id: item.id,
    name: orUndefined(item.friendlyName) ?? orUndefined(appliance?.friendlyName),
    type:
      orUndefined(item.displayCategories?.primary?.value) ??
      (types && types.length > 0 ? types.join(",") : undefined) ??
      orUndefined(appliance?.friendlyDescription) ??
      "unknown",
    reachability: reachabilityOf(item),
    room: null,
    smarthome: {
      endpointId: item.id,
      applianceId: orUndefined(appliance?.applianceId),
      manufacturerName: orUndefined(appliance?.manufacturerName) ?? orUndefined(item.manufacturer),
      connectedVia: orUndefined(appliance?.connectedVia),
      enablement: orUndefined(item.enablement),
      modelName: orUndefined(appliance?.modelName) ?? orUndefined(item.model),
      dmsBacked:
        item.legacyIdentifiers?.dmsIdentifier !== undefined &&
        item.legacyIdentifiers.dmsIdentifier !== null,
    },
  };
}

export function parseEndpoints(raw: unknown, endpoint: string): Device[] {
  const parsed = endpointItemsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ResponseShapeError(endpoint, "expected a flat list of endpoints", parsed.error);
  }
  return parsed.data.map(mapEndpoint);
}
