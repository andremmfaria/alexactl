import { z } from "zod";
import { ResponseShapeError } from "../../utils/errors.js";
import { describeIssues, describeShape } from "./shapeSummary.js";
import { Reachability, type Device } from "../../utils/types.js";

// Wire schema for items of alexa-remote2 getSmarthomeDevicesV2, which unwraps
// data.endpoints.items of the /nexus/v1/graphql endpoints query into a FLAT list. (The older
// getSmarthomeDevices wraps the same items into a nested locationDetails object, which is why
// treating its result as an array always produced an empty inventory.)
//
// Confirmed against one real account (amazon.co.uk, 96 endpoints, library 8.1.1): the list is
// flat, `manufacturer`, `model` and `serialNumber` are `{ value: { text } }` objects (not plain
// strings; `model` can be null), and reachability lives in
// legacyAppliance.applianceNetworkState.reachability (only "REACHABLE" was seen). The query has
// no room or location field; group membership comes from the groups list. See __fixtures__/endpoints.ts.
//
// Tolerant on purpose: unknown keys pass, only `id` is required, so benign additions are fine and
// structural drift becomes a ResponseShapeError at this boundary.
const nullishString = z.string().nullish();
const textValue = z
  .looseObject({ value: z.looseObject({ text: nullishString }).nullish() })
  .nullish();

// The Echo identity of a dms backed endpoint. Read leniently: a malformed value only loses the
// join key, it never fails the inventory.
const dmsIdentifierSchema = z.looseObject({
  deviceType: textValue,
  deviceSerialNumber: textValue,
});

export const endpointItemSchema = z.looseObject({
  id: z.string().min(1),
  endpointId: nullishString,
  friendlyName: nullishString,
  enablement: nullishString,
  manufacturer: textValue,
  model: textValue,
  serialNumber: textValue,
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
      applianceNetworkState: z.looseObject({ reachability: nullishString }).nullish(),
    })
    .nullish(),
});
export type EndpointItem = z.infer<typeof endpointItemSchema>;

export const endpointItemsSchema = z.array(endpointItemSchema);

const orUndefined = (value: string | null | undefined): string | undefined =>
  value === null || value === undefined || value === "" ? undefined : value;

// Only "REACHABLE" has been observed live. "UNREACHABLE" is the documented counterpart of the
// Alexa connectivity state and is mapped to offline; any other or missing value stays unknown.
function reachabilityOf(item: EndpointItem): Reachability {
  const state = item.legacyAppliance?.applianceNetworkState?.reachability;
  if (state === "REACHABLE") return Reachability.Online;
  if (state === "UNREACHABLE") return Reachability.Offline;
  return Reachability.Unknown;
}

export function mapEndpoint(item: EndpointItem): Device {
  const appliance = item.legacyAppliance;
  const types = appliance?.applianceTypes;
  const dms = dmsIdentifierSchema.safeParse(item.legacyIdentifiers?.dmsIdentifier).data;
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
    groups: [],
    smarthome: {
      endpointId: item.id,
      applianceId: orUndefined(appliance?.applianceId),
      manufacturerName:
        orUndefined(appliance?.manufacturerName) ?? orUndefined(item.manufacturer?.value?.text),
      connectedVia: orUndefined(appliance?.connectedVia),
      enablement: orUndefined(item.enablement),
      modelName: orUndefined(appliance?.modelName) ?? orUndefined(item.model?.value?.text),
      dmsBacked:
        item.legacyIdentifiers?.dmsIdentifier !== undefined &&
        item.legacyIdentifiers.dmsIdentifier !== null,
      dmsSerialNumber: dms?.deviceSerialNumber?.value?.text || undefined,
      dmsDeviceType: dms?.deviceType?.value?.text || undefined,
    },
  };
}

export function parseEndpoints(raw: unknown, endpoint: string): Device[] {
  const parsed = endpointItemsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ResponseShapeError(
      endpoint,
      `expected a flat list of endpoints; received ${describeShape(raw)}; ${describeIssues(parsed.error)}`,
      parsed.error,
    );
  }
  return parsed.data.map(mapEndpoint);
}
