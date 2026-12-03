import * as generated from "../../../lib/alexa-client/src/generated/graphql/graphql.js";
import { GuardRefusal, checkReadDocument } from "./guard.js";

// Named documents the harness may be asked for: every generated operation document, keyed by its
// operation name. Mutations are listed on purpose (so a request for one is a clear refusal, not an
// "unknown name"); the guard in guard.ts is what decides, never this table.
export function documentTable(): ReadonlyMap<string, string> {
  const table = new Map<string, string>();
  for (const [key, value] of Object.entries(generated)) {
    if (!key.endsWith("Document") || !(value instanceof String)) continue;
    const text = String(value);
    try {
      table.set(checkReadDocument(text).name, text);
    } catch (err) {
      // Not a read document: keep it under its name by a loose pattern so the refusal is explicit.
      if (!(err instanceof GuardRefusal)) throw err;
      const m = /^\s*(?:mutation|subscription)\s+([_A-Za-z][_0-9A-Za-z]*)/m.exec(text);
      if (m?.[1] !== undefined) table.set(m[1], text);
    }
  }
  return table;
}
