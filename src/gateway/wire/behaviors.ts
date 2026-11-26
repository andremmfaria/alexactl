import { z } from "zod";
import { RateLimitedError, ResponseShapeError } from "../../utils/errors.js";

// Response checks for /api/behaviors (routine writes). UNVERIFIED against a live account. The one
// documented failure mode that matters is HTTP 200 with a body like
// {"message":"Input failed to validate."}: a 200 is not success.

export const BEHAVIORS_AUTOMATIONS_PATH = "/api/behaviors/automations";
export const BEHAVIORS_VALIDATE_PATH = "/api/behaviors/operation/validate";

const FAILURE_TEXT = /fail|invalid|error|exception|not (valid|allowed|found)|forbidden/i;

function failureText(raw: unknown): string | undefined {
  if (typeof raw === "string") return FAILURE_TEXT.test(raw) ? raw : undefined;
  const message = (raw as { message?: unknown } | null)?.message;
  return typeof message === "string" && FAILURE_TEXT.test(message) ? message : undefined;
}

const validateSchema = z.looseObject({
  result: z.string().nullish(),
  operationPayload: z.union([z.string(), z.record(z.string(), z.unknown())]).nullish(),
  message: z.string().nullish(),
});

// The validate call returns the server-normalized operationPayload that a node must carry. Some
// action types answer VALID without a payload; the caller's payload is used then (as alexa-mcp does).
export function parseValidateResponse(
  raw: unknown,
  type: string,
  fallback: Record<string, unknown>,
): Record<string, unknown> {
  const endpoint = "operation/validate";
  const failure = failureText(raw);
  if (failure) throw new ResponseShapeError(endpoint, `${type}: ${failure.slice(0, 200)}`);
  const parsed = validateSchema.safeParse(raw);
  if (!parsed.success)
    throw new ResponseShapeError(endpoint, `${type}: unexpected answer`, parsed.error);
  const { result, operationPayload } = parsed.data;
  if (result !== "VALID" && !operationPayload) {
    throw new ResponseShapeError(
      endpoint,
      `${type}: not confirmed VALID (result ${String(result)})`,
    );
  }
  if (result !== undefined && result !== null && result !== "VALID") {
    throw new ResponseShapeError(endpoint, `${type}: ${result}`);
  }
  if (typeof operationPayload === "string") {
    try {
      const decoded: unknown = JSON.parse(operationPayload);
      if (typeof decoded === "object" && decoded !== null && !Array.isArray(decoded)) {
        return decoded as Record<string, unknown>;
      }
    } catch {
      // falls through to the shape error below
    }
    throw new ResponseShapeError(endpoint, `${type}: operationPayload is not a JSON object`);
  }
  return operationPayload ?? fallback;
}

// Checks the answer to a create, edit or delete. A 200 whose body carries failure text is a
// failure. A create must also return the new id; its absence is a failure even though the routine
// may exist (the message says so), because it cannot be verified or referred to otherwise.
export function parseRoutineWriteResponse(
  raw: unknown,
  endpoint: string,
  requireId: boolean,
): string | undefined {
  if (typeof raw === "string" && /too many requests/i.test(raw)) throw new RateLimitedError();
  const failure = failureText(raw);
  if (failure) {
    throw new ResponseShapeError(endpoint, `Amazon answered 200 with: ${failure.slice(0, 200)}`);
  }
  const body = raw as Record<string, unknown> | null;
  const candidate = body?.["automationId"] ?? body?.["behaviorId"] ?? body?.["id"];
  const id = typeof candidate === "string" && candidate !== "" ? candidate : undefined;
  if (requireId && !id) {
    throw new ResponseShapeError(
      endpoint,
      "the response carries no automationId, so the create is not confirmed (the routine may exist; check with routines list before trying again, create is never retried)",
    );
  }
  return id;
}
