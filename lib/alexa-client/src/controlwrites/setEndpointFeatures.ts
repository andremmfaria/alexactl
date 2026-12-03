// Typed setEndpointFeatures request builder and parser (plan D11, decision D-011).
// Builder and parser only: nothing here is wired to a CLI or gateway. The safety rules live in the
// builder so no caller can skip them: category deny list, one target per call, verified names only.
import {
  SetEndpointFeaturesDocument,
  type SetEndpointFeaturesMutationVariables,
} from "../generated/graphql/graphql.js";
import type { GraphqlClient } from "../runtime/graphql.js";
import { ok, type ApiResult, type GraphqlErrorItem } from "../runtime/types.js";

/** Feature and operation names the live protocol verified (D11). Payload shapes are UNKNOWN. */
export const VERIFIED_FEATURES = {
  power: ["turnOn", "turnOff"],
  brightness: ["setBrightness"],
  range: ["setRangeValue"],
} as const satisfies Record<string, readonly string[]>;

/**
 * Display category words that refuse control. Matched as case insensitive substrings of the
 * category, so SMARTLOCK, GARAGE_DOOR and SECURITY_PANEL are all caught. Substring matching also
 * refuses some harmless categories (an OUTDOOR one); over refusal is the safe side.
 */
export const DENIED_CATEGORY_WORDS = [
  "lock",
  "door",
  "garage",
  "gate",
  "security",
  "camera",
  "thermostat",
  "siren",
] as const;

declare const unverifiedPayloadBrand: unique symbol;

/** A payload value minted by `unverifiedPayload` for one verified feature and operation. */
export interface UnverifiedPayload {
  readonly [unverifiedPayloadBrand]: true;
}

const minted = new WeakMap<object, { feature: string; operation: string; value: unknown }>();

export type RefusalReason =
  "deniedCategory" | "unknownCategory" | "unverifiedFeature" | "oneTarget" | "invalidRequest";

export interface Refusal {
  readonly reason: RefusalReason;
  readonly message: string;
}

export interface Refused {
  readonly status: "refused";
  readonly refusal: Refusal;
}

const refuse = (reason: RefusalReason, message: string): Refused => ({
  status: "refused",
  refusal: { reason, message },
});

const isVerified = (feature: string, operation: string): boolean =>
  Object.prototype.hasOwnProperty.call(VERIFIED_FEATURES, feature) &&
  (VERIFIED_FEATURES as Record<string, readonly string[]>)[feature]?.includes(operation) === true;

/** Only a verified feature and operation pair can produce a payload value (D11 steelman mitigation). */
export function unverifiedPayload(
  featureName: string,
  featureOperationName: string,
  value: unknown,
): { status: "ok"; payload: UnverifiedPayload } | Refused {
  if (!isVerified(featureName, featureOperationName))
    return refuse("unverifiedFeature", "no payload for an unverified feature or operation");
  const token = Object.freeze({}) as UnverifiedPayload;
  minted.set(token, { feature: featureName, operation: featureOperationName, value });
  return { status: "ok", payload: token };
}

export interface SetEndpointFeaturesRequest {
  readonly endpointId: string;
  /** Primary display category from the inventory. Required: an unknown category is refused. */
  readonly displayCategory: string | undefined;
  readonly featureName: string;
  readonly featureOperationName: string;
  readonly instance?: string;
  readonly payload?: UnverifiedPayload;
}

export interface BuildOptions {
  /** Test only opt in that lets unverified feature names through. Never lifts the category deny list. */
  readonly allowUnverified?: boolean;
}

export interface FeatureControlRequestVariable {
  readonly endpointId: string;
  readonly featureName: string;
  readonly featureOperationName: string;
  readonly instance?: string;
  readonly payload?: unknown;
}

export interface SetEndpointFeaturesVariables {
  readonly input: { readonly featureControlRequests: readonly FeatureControlRequestVariable[] };
}

export type BuildResult =
  { readonly status: "ok"; readonly variables: SetEndpointFeaturesVariables } | Refused;

export function buildSetEndpointFeatures(
  requests: readonly SetEndpointFeaturesRequest[],
  options: BuildOptions = {},
): BuildResult {
  if (requests.length !== 1)
    return refuse("oneTarget", "exactly one request per call, no batching");
  const r = requests[0];
  if (!r.endpointId || !r.featureName || !r.featureOperationName)
    return refuse(
      "invalidRequest",
      "endpointId, featureName and featureOperationName are required",
    );
  const category = r.displayCategory?.trim().toLowerCase() ?? "";
  if (category === "")
    return refuse("unknownCategory", "display category unknown, control refused");
  const word = DENIED_CATEGORY_WORDS.find((w) => category.includes(w));
  if (word !== undefined)
    return refuse("deniedCategory", `control refused for display category containing "${word}"`);
  if (options.allowUnverified !== true && !isVerified(r.featureName, r.featureOperationName))
    return refuse("unverifiedFeature", "unverified feature or operation name");
  let payload: { value: unknown } | undefined;
  if (r.payload !== undefined) {
    const m = minted.get(r.payload);
    if (m?.feature !== r.featureName || m.operation !== r.featureOperationName)
      return refuse("invalidRequest", "payload was not minted for this feature and operation");
    payload = { value: m.value };
  }
  return {
    status: "ok",
    variables: {
      input: {
        featureControlRequests: [
          {
            endpointId: r.endpointId,
            featureName: r.featureName,
            featureOperationName: r.featureOperationName,
            ...(r.instance !== undefined ? { instance: r.instance } : {}),
            ...(payload ? { payload: payload.value } : {}),
          },
        ],
      },
    },
  };
}

export interface FeatureControlResponse {
  readonly endpointId?: string;
  readonly featureName?: string;
  readonly instance?: string;
  readonly featureOperationName?: string;
  readonly payload?: unknown;
  readonly code?: string | number;
}

export interface FeatureControlError {
  readonly endpointId?: string;
  readonly featureName?: string;
  readonly instance?: string;
  readonly featureOperationName?: string;
  readonly code?: string | number;
  readonly message?: string;
}

export interface SetEndpointFeaturesOutcome {
  readonly featureControlResponses: readonly FeatureControlResponse[];
  readonly errors: readonly FeatureControlError[];
  readonly graphqlErrors: readonly GraphqlErrorItem[];
  /** True only when all three are clean and at least one response came back (spec 6.7). */
  readonly success: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);
const code = (v: unknown): string | number | undefined =>
  typeof v === "string" || typeof v === "number" ? v : undefined;
const list = (v: unknown): Record<string, unknown>[] =>
  (Array.isArray(v) ? v : v === undefined || v === null ? [] : [v]).filter(isRecord);
const pick = <T extends object>(o: T): T =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/** Parses the mutation data (already tolerant-validated by GraphqlClient) into the outcome lists. */
export function parseSetEndpointFeatures(
  data: unknown,
  graphqlErrors: readonly GraphqlErrorItem[] = [],
): SetEndpointFeaturesOutcome {
  const root = isRecord(data) ? data["setEndpointFeatures"] : undefined;
  const body = isRecord(root) ? root : {};
  const featureControlResponses = list(body["featureControlResponses"]).map(
    (e): FeatureControlResponse =>
      pick({
        endpointId: str(e["endpointId"]),
        featureName: str(e["featureName"]),
        instance: str(e["instance"]),
        featureOperationName: str(e["featureOperationName"]),
        payload: e["payload"],
        code: code(e["code"]),
      }),
  );
  const errors = list(body["errors"]).map((e): FeatureControlError =>
    pick({
      endpointId: str(e["endpointId"]),
      featureName: str(e["featureName"]),
      instance: str(e["instance"]),
      featureOperationName: str(e["featureOperationName"]),
      code: code(e["code"]),
      message: str(e["message"]),
    }),
  );
  return {
    featureControlResponses,
    errors,
    graphqlErrors,
    success:
      featureControlResponses.length > 0 && errors.length === 0 && graphqlErrors.length === 0,
  };
}

export class SetEndpointFeaturesClient {
  constructor(
    private readonly graphql: GraphqlClient,
    private readonly options: BuildOptions = {},
  ) {}

  /** One request, no retry, no ladder. A refusal sends nothing. */
  async set(
    requests: readonly SetEndpointFeaturesRequest[],
  ): Promise<Refused | ApiResult<SetEndpointFeaturesOutcome>> {
    const built = buildSetEndpointFeatures(requests, this.options);
    if (built.status === "refused") return built;
    // The generated input type predates `instance` and `payload` (spec 6.7), so cast the envelope.
    const res = await this.graphql.run(
      SetEndpointFeaturesDocument,
      built.variables as unknown as SetEndpointFeaturesMutationVariables,
    );
    if (res.status === "error") {
      // Top level GraphQL errors are the third list; every other failure stays an error.
      if (res.error.kind === "graphqlErrors")
        return ok(parseSetEndpointFeatures(undefined, res.error.graphqlErrors ?? []));
      return res;
    }
    return ok(parseSetEndpointFeatures(res.data));
  }
}
