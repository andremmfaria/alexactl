import type { z } from "zod";

const kindOf = (value: unknown): string =>
  value === null ? "null" : Array.isArray(value) ? `array(${value.length})` : typeof value;

const MAX_KEYS = 12;

function keysOf(value: object): string {
  const entries = Object.entries(value);
  const shown = entries.slice(0, MAX_KEYS).map(([key, v]) => `${key}:${kindOf(v)}`);
  const more = entries.length > MAX_KEYS ? `,+${entries.length - MAX_KEYS} more` : "";
  return `{${shown.join(",")}${more}}`;
}

// Key names and value kinds only, never values, so it is safe to put in an error message that
// ends up in a drift report. For an array the first item is described as well.
export function describeShape(raw: unknown): string {
  if (Array.isArray(raw)) {
    const first: unknown = raw[0];
    const item =
      first && typeof first === "object" && !Array.isArray(first)
        ? ` first item ${keysOf(first)}`
        : raw.length > 0
          ? ` first item ${kindOf(first)}`
          : "";
    return `array(${raw.length})${item}`;
  }
  if (raw && typeof raw === "object") return `object ${keysOf(raw)}`;
  return kindOf(raw);
}

// First few validation issues as "path: message". Zod messages name the expected and received
// kinds, not the received value.
export function describeIssues(error: z.ZodError, limit = 3): string {
  const shown = error.issues
    .slice(0, limit)
    .map((issue) => `${issue.path.map(String).join(".") || "(root)"}: ${issue.message}`);
  const more = error.issues.length > limit ? ` (+${error.issues.length - limit} more)` : "";
  return `issues ${shown.join(" | ")}${more}`;
}
