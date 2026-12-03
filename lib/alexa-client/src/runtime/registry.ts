import type { ZodType } from "zod";
import * as gql from "../generated/validators/graphql.js";
import * as rest from "../generated/validators/rest.js";

const collect = (mod: Record<string, unknown>, suffix: string): ReadonlyMap<string, ZodType> => {
  const m = new Map<string, ZodType>();
  for (const [k, v] of Object.entries(mod)) {
    if (k.endsWith(suffix) && typeof (v as ZodType | undefined)?.safeParse === "function") {
      m.set(k.slice(0, -suffix.length), v as ZodType);
    }
  }
  return m;
};

/** GraphQL operation name to its `<Op>ResultSchema`. Derived from the generated module. */
export const graphqlValidators: ReadonlyMap<string, ZodType> = collect(gql, "ResultSchema");
/** REST operation id to its `<id>ResponseSchema`. */
export const restValidators: ReadonlyMap<string, ZodType> = collect(rest, "ResponseSchema");

const OP_NAME = /^\s*(query|mutation|subscription)\s+([_A-Za-z][_0-9A-Za-z]*)/m;

/** Operation kind and name of a document text, or null when it has no named operation. */
export function parseOperation(
  text: string,
): { kind: "query" | "mutation" | "subscription"; name: string } | null {
  const m = OP_NAME.exec(text);
  return m ? { kind: m[1] as "query" | "mutation" | "subscription", name: m[2] } : null;
}
