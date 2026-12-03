import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test } from "@jest/globals";
import { classifyLibError } from "../adapters/remoteLib.js";
import {
  AlexaError,
  AmbiguousForbiddenError,
  AuthExpiredError,
  EndpointRetiredError,
  RateLimitedError,
  classifyHttpFailure,
} from "../../utils/errors.js";

// The golden table is shared with the library (plan D7, T3.5). Rows with a status go through
// classifyHttpFailure, status-less rows through classifyLibError.
const TABLE = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../lib/alexa-client/spec/golden/classify.json",
);

type Outcome = "auth" | "retired" | "ambiguousForbidden" | "rateLimited" | "plain";

interface Row {
  name: string;
  input: { status?: number; contentType?: string; body?: unknown; message?: string };
  expected: { kind: string | null };
  alexactl?: { outcome?: Outcome; skip?: boolean; reason: string };
}

// Library kind to alexactl outcome. shape, transport and graphqlErrors have no class of their own
// today: all are a bare AlexaError. captcha has no mapping yet, so captcha rows carry an override.
const KIND_TO_OUTCOME: Record<string, Outcome> = {
  auth: "auth",
  retired: "retired",
  ambiguousForbidden: "ambiguousForbidden",
  rateLimited: "rateLimited",
  shape: "plain",
  transport: "plain",
  graphqlErrors: "plain",
};

function outcomeOf(err: Error): Outcome {
  if (err instanceof AuthExpiredError) return "auth";
  if (err instanceof EndpointRetiredError) return "retired";
  if (err instanceof AmbiguousForbiddenError) return "ambiguousForbidden";
  if (err instanceof RateLimitedError) return "rateLimited";
  expect(err.constructor).toBe(AlexaError);
  return "plain";
}

const rows = (JSON.parse(readFileSync(TABLE, "utf8")) as { rows: Row[] }).rows;

test("the golden table has rows", () => {
  expect(rows.length).toBeGreaterThan(20);
});

test.each(rows.map((r) => [r.name, r] as const))("golden: %s", (_name, row) => {
  if (row.alexactl?.skip) return;
  const { status, contentType, body, message } = row.input;
  const text = typeof body === "string" ? body : undefined;
  const err =
    status !== undefined
      ? classifyHttpFailure(status, contentType, "/api/x", undefined, text)
      : classifyLibError(new Error(message ?? "unknown"), body, "/api/x");
  const want = row.alexactl?.outcome ?? KIND_TO_OUTCOME[row.expected.kind ?? ""];
  expect(outcomeOf(err)).toBe(want);
});
