import type { z } from "zod";
import {
  operationsDocSchema,
  scopeSchema,
  specJsonSchema,
  type OperationsDoc,
  type Scope,
  type SpecJson,
} from "./model.js";
import { profilesDocSchema, type ProfilesDoc } from "./profiles.js";

export type ValidationResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

// Errors carry the path and the zod issue code only, never the offending input, so a hostile
// string in a spec file cannot reach logs or terminals through a validation failure.
function run<T>(schema: z.ZodType<T>, input: unknown): ValidationResult<T> {
  const parsed = schema.safeParse(input);
  if (parsed.success) {
    return { ok: true, value: parsed.data };
  }
  return {
    ok: false,
    errors: parsed.error.issues.map((i) => `${i.path.join(".") || "(root)"}: ${i.code}`),
  };
}

export const validateOperations = (input: unknown): ValidationResult<OperationsDoc> =>
  run(operationsDocSchema, input);
export const validateScope = (input: unknown): ValidationResult<Scope> => run(scopeSchema, input);
export const validateSpecJson = (input: unknown): ValidationResult<SpecJson> =>
  run(specJsonSchema, input);
export const validateProfiles = (input: unknown): ValidationResult<ProfilesDoc> =>
  run(profilesDocSchema, input);
