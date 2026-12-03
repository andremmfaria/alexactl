// Shared shapes of the typed read wrappers (T3.7). A read answers `ok` with data, or `unknown`.
// "Absent" is never a read-level status: it exists only per id inside an `ok` listEndpoints
// answer, and only when the answer was clean and does not contain the id (plan R1, T1.1 rule).
import type { LibError } from "../runtime/types.js";

export type UnknownReason =
  /** The library returned an error (transport, graphql errors, shape, auth ...). */
  | "error"
  /** A node the read needs came back null, so nothing can be concluded. */
  | "null"
  /** The answer is clean but partial or paged, so a missing item proves nothing. */
  | "incomplete"
  /** The answer parsed but does not have the expected layout. */
  | "malformed";

export interface ReadUnknown {
  readonly status: "unknown";
  readonly reason: UnknownReason;
  readonly message: string;
  /** Present when `reason` is `error`. */
  readonly error?: LibError;
}

export type ReadResult<T> = ({ readonly status: "ok" } & T) | ReadUnknown;

export const unknownFromError = (error: LibError): ReadUnknown => ({
  status: "unknown",
  reason: "error",
  message: error.message,
  error,
});

export const unknownRead = (
  reason: Exclude<UnknownReason, "error">,
  message: string,
): ReadUnknown => ({
  status: "unknown",
  reason,
  message,
});

export type Rec = Record<string, unknown>;

export const isRec = (v: unknown): v is Rec =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** The tolerant validators accept an object where a list is expected; normalize without guessing. */
export const asList = (v: unknown): unknown[] | undefined =>
  Array.isArray(v) ? v : isRec(v) ? [v] : undefined;

export const text = (v: unknown): string | undefined => (typeof v === "string" ? v : undefined);

/** `{value: {text}}` name objects used all over the schema. */
export const nameText = (v: unknown): string | undefined =>
  isRec(v) && isRec(v["value"]) ? text(v["value"]["text"]) : undefined;
