import { load } from "js-yaml";

// The REST part of scope.yaml (plan D2, T2.4), read by the extractor and the REST generator. The
// library validator in lib/alexa-client/src/spec validates the whole file; this loader reads the
// three REST fields only and fails loudly on anything else, so the tools do not depend on the
// library build output. The text is data: it is parsed and matched, never evaluated.

export interface RestScope {
  restFamilies: string[];
  restCatalogCount: number;
  excludedRest: number;
}

const FAMILY = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const isCount = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 0;

export function loadScope(yamlText: string): RestScope {
  const doc = load(yamlText) as Record<string, unknown> | null | undefined;
  const fams = doc?.["restFamilies"];
  const count = doc?.["restCatalogCount"];
  const excluded = (doc?.["excludedCounts"] as Record<string, unknown> | undefined)?.["rest"];
  if (
    !Array.isArray(fams) ||
    fams.length === 0 ||
    !fams.every((f): f is string => typeof f === "string" && FAMILY.test(f)) ||
    new Set(fams).size !== fams.length ||
    !isCount(count) ||
    !isCount(excluded)
  ) {
    throw new Error("scope: restFamilies, restCatalogCount or excludedCounts.rest is invalid");
  }
  return { restFamilies: fams, restCatalogCount: count, excludedRest: excluded };
}
