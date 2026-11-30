import { z } from "zod";
import { UsageError } from "../utils/errors.js";
import type { Session } from "./sessionStore.js";

const nonEmpty = z.string().min(1);

// A session alexa-remote2 can renew on its own. macDms (the device private key and adp token) only
// comes from the device registration of the proxy login, so a bare refresh token is not enough:
// without it the library re-initialises on every start. Extra fields are kept as they are.
export const completeSessionSchema = z.looseObject({
  localCookie: nonEmpty,
  refreshToken: nonEmpty,
  loginCookie: nonEmpty,
  macDms: z.looseObject({ device_private_key: nonEmpty, adp_token: nonEmpty }),
  region: nonEmpty.optional(),
});

// Zod messages can quote nothing from the input, but only the field paths are used anyway, so a
// value never reaches an error message.
function describeProblems(error: z.ZodError): string {
  const fields = new Set(error.issues.map((issue) => issue.path.join(".") || "(root)"));
  return [...fields].join(", ");
}

// Checks an already parsed value; used on import and before an export.
export function validateCompleteSession(value: unknown): Session {
  const parsed = completeSessionSchema.safeParse(value);
  if (!parsed.success) {
    throw new UsageError(
      `The session is not complete: missing or invalid ${describeProblems(parsed.error)}. ` +
        "It must come from a finished proxy login (localCookie, refreshToken, loginCookie and macDms).",
    );
  }
  return parsed.data as Session;
}

// Parses session JSON text. A JSON syntax error is reported without quoting the text, because
// the text is a credential.
export function parseSessionJson(text: string): Session {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new UsageError(
      'The input is not valid JSON. Expected the output of "alexactl session export"; a bare cookie string cannot work because it carries no macDms.',
    );
  }
  return validateCompleteSession(value);
}
