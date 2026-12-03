import { z } from "zod";
import {
  CONFIDENCE_LABELS,
  EVIDENCE_SOURCES,
  FACT_NAMES,
  OPERATION_KINDS,
  SAFETY_CLASSES,
} from "./labels.js";

// Identifier shapes are deliberately narrow so an id can never carry shell, template or
// markup syntax. Free text (`note`) is data: it is length bounded and free of control
// characters, and nothing in this package evaluates, interpolates or executes it.
// Keep these patterns in step with spec/schema/operations.schema.json.
export const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
export const REF_PATTERN = /^[A-Za-z0-9._:#/-]{1,200}$/;
export const PATH_PATTERN = /^[A-Za-z0-9_.[\]]{1,200}$/;
export const NOTE_MAX = 500;

const id = z.string().regex(ID_PATTERN);
const hasNoControlChars = (s: string): boolean =>
  [...s].every((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code >= 0x20 && code !== 0x7f;
  });

export const factSchema = z
  .strictObject({
    label: z.enum(CONFIDENCE_LABELS),
    fixtureId: id.optional(),
    refutation: id.optional(),
    note: z.string().max(NOTE_MAX).refine(hasNoControlChars).optional(),
  })
  .superRefine((fact, ctx) => {
    if (fact.label === "VERIFIED-live" && fact.fixtureId === undefined) {
      ctx.addIssue({
        code: "custom",
        path: ["fixtureId"],
        message: "VERIFIED-live needs fixtureId",
      });
    }
    if (fact.label === "REFUTED" && fact.refutation === undefined) {
      ctx.addIssue({ code: "custom", path: ["refutation"], message: "REFUTED needs refutation" });
    }
  });

export const evidenceSchema = z.strictObject({
  id,
  source: z.enum(EVIDENCE_SOURCES),
  ref: z.string().regex(REF_PATTERN),
});

export const operationSchema = z.strictObject({
  id,
  family: id,
  kind: z.enum(OPERATION_KINDS),
  safety: z.enum(SAFETY_CLASSES),
  evidence: z.array(evidenceSchema).min(1),
  labels: z.strictObject({
    [FACT_NAMES[0]]: factSchema,
    [FACT_NAMES[1]]: factSchema,
    [FACT_NAMES[2]]: factSchema,
    [FACT_NAMES[3]]: factSchema,
  }),
  requiredPaths: z.array(z.string().regex(PATH_PATTERN)).optional(),
});

export const operationsDocSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    operations: z.array(operationSchema),
  })
  .superRefine((d, ctx) => {
    const seen = new Set<string>();
    d.operations.forEach((op, i) => {
      if (seen.has(op.id)) {
        ctx.addIssue({ code: "custom", path: ["operations", i, "id"], message: "duplicate id" });
      }
      seen.add(op.id);
    });
  });

export const scopeSchema = z.strictObject({
  schemaVersion: z.literal(1),
  families: z.array(id),
  graphqlOperations: z.array(id),
  restOperations: z.array(id),
  // REST catalog scope (D2): the first path segment after /api that the catalog covers, and the
  // asserted size of the scoped catalog. The extractor and the REST generator both read these, so
  // this file is the one source of truth for the family list.
  restFamilies: z.array(id).min(1),
  restCatalogCount: z.number().int().nonnegative(),
  // Recorded so the extractor count check is against the scoped figure plus the excluded count.
  excludedCounts: z.strictObject({
    graphql: z.number().int().nonnegative(),
    rest: z.number().int().nonnegative(),
  }),
});

const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const nullableText = z.string().max(200).refine(hasNoControlChars).nullable();

export const specJsonSchema = z.strictObject({
  specVersion: z.string().regex(SEMVER),
  // Filled by the import (T2.2 and later); null until then.
  source: z.strictObject({
    apkVersionName: nullableText,
    apkVersionCode: nullableText,
    apkSha256: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .nullable(),
    bundleVersion: nullableText,
    extractionDate: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .nullable(),
    provenanceVerdict: nullableText,
  }),
  generators: z.strictObject({
    typespec: nullableText,
    codegen: nullableText,
    openapiTypescript: nullableText,
    emitter: nullableText,
  }),
  contentHash: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .nullable(),
});

export type Fact = z.infer<typeof factSchema>;
export type OperationRecord = z.infer<typeof operationSchema>;
export type OperationsDoc = z.infer<typeof operationsDocSchema>;
export type Scope = z.infer<typeof scopeSchema>;
export type SpecJson = z.infer<typeof specJsonSchema>;
