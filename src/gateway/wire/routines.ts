import { z } from "zod";
import { ResponseShapeError } from "../../utils/errors.js";
import type { Routine } from "../../utils/types.js";

// Wire schema for alexa-remote2 getAutomationRoutines (GET /api/behaviors/v2/automations). Read
// shape confirmed against one real account (12 routines): automationId and name at the top level,
// status ENABLED or DISABLED, no sequence.name (the sequence has startNode instead). See
// tests/support/fixtures/recorded.
export const routineSchema = z.looseObject({
  automationId: z.string().min(1),
  name: z.string().nullish(),
  status: z.string().nullish(),
  sequence: z.looseObject({ name: z.string().nullish() }).nullish(),
});
export const routinesSchema = z.array(routineSchema);

export function parseRoutines(raw: unknown, endpoint: string): Routine[] {
  const parsed = routinesSchema.safeParse(raw);
  if (!parsed.success) {
    throw new ResponseShapeError(endpoint, "expected a list of routines", parsed.error);
  }
  // Re-read the original items so `raw` keeps every field, including ones the schema ignores.
  return parsed.data.map((r, index) => ({
    id: r.automationId,
    name: r.name || r.sequence?.name || null,
    status: r.status ?? undefined,
    raw: (raw as unknown[])[index],
  }));
}
