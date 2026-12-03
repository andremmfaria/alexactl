import type { ProfileId } from "./profiles.js";

// Port for the private identity state (D-006 rule 7). The file backed implementation lives in
// alexactl (T4.2, src/gateway/client/identityStore.ts). The library never touches files.

export type BodyClass = "json" | "html" | "text" | "empty";
export type ContentTypeClass = "json" | "html" | "text" | "other" | "none";

/** One ladder attempt as logged. No headers, cookies, bodies or user agent text, by shape. */
export interface AttemptRecord {
  /** ISO 8601 timestamp. */
  readonly timestamp: string;
  readonly operation: string;
  readonly profile: ProfileId;
  readonly host: string;
  readonly status?: number;
  readonly contentTypeClass: ContentTypeClass;
  readonly bodyClass: BodyClass;
  /** Requests seen at the transport port for this attempt (the wire may carry more). */
  readonly httpsGetCount: number;
}

/** Per host marker: one ladder run per host per 24 hours, and the 24 hour lock after a stop. */
export interface LadderMarker {
  readonly lastRunAt: number;
  readonly lockedUntil?: number;
}

/** A recommendation only: normal reads keep P0 until the owner accepts it. */
export interface Verdict {
  readonly host: string;
  readonly family: string;
  readonly profile: ProfileId;
  readonly at: number;
}

export interface IdentityStore {
  /** The `live-halt` kill switch marker exists. */
  isHalted(): Promise<boolean>;
  /** OG-LADDER is recorded in the approvals file and not older than 30 days. */
  ladderAcknowledged(): Promise<boolean>;
  /** The owner read the attempt log of the previous run and confirmed no Amazon security mail. */
  lastRunConfirmed(host: string): Promise<boolean>;
  getMarker(host: string): Promise<LadderMarker | undefined>;
  setMarker(host: string, marker: LadderMarker): Promise<void>;
  appendAttempt(record: AttemptRecord): Promise<void>;
  getVerdict(host: string, family: string): Promise<Verdict | undefined>;
  putVerdict(verdict: Verdict): Promise<void>;
  /** The owner recorded acceptance of this verdict in the approvals file. */
  verdictAccepted(host: string, family: string): Promise<boolean>;
}

export interface Clock {
  now(): number;
  sleep(ms: number): Promise<void>;
}
