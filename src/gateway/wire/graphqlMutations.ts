import { z } from "zod";
import { RateLimitedError, ResponseShapeError } from "../../utils/errors.js";
import type { TransportRequest } from "../../utils/types.js";

// GraphQL write documents for /nexus/v1/graphql. UNVERIFIED against a live account: the text is
// taken from AlexaPy (alexapy/const.py) and cli-anything-alexa (core/groups.py), read as source,
// never run against Amazon from this repository.

export const GRAPHQL_PATH = "/nexus/v1/graphql";

export const FORGET_ENDPOINT_MUTATION =
  "mutation ForgetEndpoint($input: ForgetEndpointInput!) { forgetEndpoint(forgetEndpointInput: $input) { endpointId } }";

// Group writes. The input type names and fields are copied from cli-anything-alexa core/groups.py.
// `associatedUnitIds` is deliberately never sent: it is reported to cause BAD_REQUEST on create.
export const CREATE_GROUP_MUTATION =
  "mutation($in:CreateDeviceGroupInput!){ createDeviceGroup(createDeviceGroupInput:$in){ __typename } }";
export const UPDATE_GROUP_MUTATION =
  "mutation($in:UpdateDeviceGroupInput!){ updateDeviceGroup(updateDeviceGroupInput:$in){ __typename } }";
export const DELETE_GROUP_MUTATION =
  "mutation($in:DeleteDeviceGroupInput!){ deleteDeviceGroup(deleteDeviceGroupInput:$in){ __typename } }";

export function buildGraphqlRequest(
  query: string,
  variables?: Record<string, unknown>,
): TransportRequest {
  return {
    method: "POST",
    path: GRAPHQL_PATH,
    // `variables` stays a real object so arrays inside it serialize as JSON arrays; a stringified
    // list is coerced to a one-element list by the server and silently does nothing.
    body: JSON.stringify(variables === undefined ? { query } : { query, variables }),
    timeoutMs: 30000,
  };
}

const envelopeSchema = z.looseObject({
  errors: z.array(z.unknown()).nullish(),
  data: z.unknown().nullish(),
});

function errorSummary(errors: unknown[]): string {
  const messages = errors.map((e) => {
    const message = (e as { message?: unknown } | null)?.message;
    return typeof message === "string" ? message : JSON.stringify(e);
  });
  return messages.join("; ").slice(0, 300);
}

// Amazon answers a failed GraphQL call with HTTP 200 and an `errors` list, so the status code is
// no evidence. Returns `data[field]`; a missing or null field is treated as NOT applied.
export function parseMutationData(raw: unknown, endpoint: string, field: string): unknown {
  const envelope = envelopeSchema.safeParse(raw);
  if (!envelope.success) {
    throw new ResponseShapeError(endpoint, "expected a GraphQL response object", envelope.error);
  }
  const { errors, data } = envelope.data;
  if (errors && errors.length > 0) {
    const summary = errorSummary(errors);
    if (/too many requests|throttl|rate exceeded/i.test(summary)) throw new RateLimitedError();
    throw new ResponseShapeError(endpoint, `GraphQL errors on HTTP 200: ${summary}`);
  }
  const value = (data as Record<string, unknown> | null | undefined)?.[field];
  if (value === undefined || value === null) {
    throw new ResponseShapeError(endpoint, `GraphQL response has no data.${field}; not applied`);
  }
  return value;
}

const forgetEndpointResultSchema = z.looseObject({ endpointId: z.string().min(1) });

// The mutation echoes the forgotten endpoint id; anything else is not an acknowledgement.
export function parseForgetEndpoint(raw: unknown, requestedId: string): void {
  const endpoint = "forgetEndpoint";
  const data = parseMutationData(raw, endpoint, "forgetEndpoint");
  const parsed = forgetEndpointResultSchema.safeParse(data);
  if (!parsed.success) {
    throw new ResponseShapeError(endpoint, "expected data.forgetEndpoint.endpointId", parsed.error);
  }
  if (parsed.data.endpointId !== requestedId) {
    throw new ResponseShapeError(
      endpoint,
      `acknowledged ${parsed.data.endpointId}, which is not the requested ${requestedId}`,
    );
  }
}

// Group mutations answer an object (`{ __typename }`) on success. Their content proves nothing about
// the effect (a REMOVE with several ids has been seen to answer success while removing one), so the
// caller verifies by re-reading the group; this only rejects errors and an absent result.
export function parseGroupMutation(
  raw: unknown,
  field: "createDeviceGroup" | "updateDeviceGroup" | "deleteDeviceGroup",
): Record<string, unknown> {
  const data = parseMutationData(raw, field, field);
  if (typeof data !== "object" || Array.isArray(data)) {
    throw new ResponseShapeError(field, `expected an object at data.${field}`);
  }
  return data as Record<string, unknown>;
}
