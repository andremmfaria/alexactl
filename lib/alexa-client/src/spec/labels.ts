// The closed provenance label set (plan D3, decision D-003). Adding a label is a spec change
// and needs a spec version bump, so the set is a const tuple and not configuration.
export const CONFIDENCE_LABELS = [
  "CONFIRMED-static",
  "INFERRED",
  "VERIFIED-live",
  "REFUTED",
  "UNKNOWN",
] as const;

export type ConfidenceLabel = (typeof CONFIDENCE_LABELS)[number];

// A record labels four facts separately: an operation can exist (static) while its effect is
// unknown, as with deregisterEndpoint.
export const FACT_NAMES = ["existence", "request", "response", "semantics"] as const;

export type FactName = (typeof FACT_NAMES)[number];

export const OPERATION_KINDS = ["query", "mutation", "rest"] as const;
export const SAFETY_CLASSES = ["read", "write", "destructive"] as const;
export const EVIDENCE_SOURCES = ["spec-section", "callsite", "bundle", "fixture", "owner"] as const;
