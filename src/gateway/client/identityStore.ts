import fs from "node:fs";
import path from "node:path";
import type {
  AttemptRecord,
  IdentityStore,
  LadderMarker,
  Verdict,
} from "@andremmfaria/alexa-client/identity";
import { appendPrivateLine, ensurePrivateDir, writePrivateFile } from "../../utils/privateFs.js";
import type { Paths } from "../../utils/paths.js";

// File backed IdentityStore (plan D6 rule 7, T4.2). Every file lives in the alexactl config
// directory. Reads fail closed: a missing or unreadable approvals file means "not approved", a
// missing kill switch marker means "not stopped", and a corrupt marker or verdict file is an
// error (never silently "no previous run", which would lift the 24 hour budget).

export const HALT_FILE = "live-halt";
export const APPROVALS_FILE = "live-approvals.json";
export const ATTEMPTS_FILE = "identity-attempts.jsonl";
export const VERDICT_FILE = "identity-verdicts.json";
export const MARKER_FILE = "identity-markers.json";

const LADDER_ACK_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export interface IdentityFiles {
  halt: string;
  approvals: string;
  attempts: string;
  verdicts: string;
  markers: string;
}

export function identityFiles(paths: Pick<Paths, "configDir">): IdentityFiles {
  const dir = paths.configDir;
  return {
    halt: path.join(dir, HALT_FILE),
    approvals: path.join(dir, APPROVALS_FILE),
    attempts: path.join(dir, ATTEMPTS_FILE),
    verdicts: path.join(dir, VERDICT_FILE),
    markers: path.join(dir, MARKER_FILE),
  };
}

// Owner written approvals file (the owner edits it; this class only reads it):
//   { "ogLadder": { "recordedAt": "<ISO>" },
//     "ladderRunConfirmed": { "<host>": "<ISO>" },
//     "verdictAccepted": ["<host>/<family>"] }
interface Approvals {
  ogLadder?: { recordedAt?: unknown };
  ladderRunConfirmed?: Record<string, unknown>;
  verdictAccepted?: unknown;
}

interface VerdictFile {
  verdicts: Verdict[];
}

function readJson<T>(file: string): T | undefined {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw err;
  }
  return JSON.parse(text) as T;
}

function writeJson(file: string, value: unknown): void {
  ensurePrivateDir(path.dirname(file));
  // 0600 when the file is created; an existing file keeps its mode.
  writePrivateFile(file, `${JSON.stringify(value, null, 2)}\n`);
}

function timeOf(value: unknown): number | undefined {
  if (typeof value !== "string") return undefined;
  const t = Date.parse(value);
  return Number.isNaN(t) ? undefined : t;
}

export class FileIdentityStore implements IdentityStore {
  private readonly files: IdentityFiles;

  constructor(
    paths: Pick<Paths, "configDir">,
    private readonly now: () => number = Date.now,
  ) {
    this.files = identityFiles(paths);
  }

  isHalted(): Promise<boolean> {
    return Promise.resolve(fs.existsSync(this.files.halt));
  }

  private approvals(): Approvals | undefined {
    try {
      const value = readJson<Approvals>(this.files.approvals);
      return value !== null && typeof value === "object" ? value : undefined;
    } catch {
      return undefined; // unreadable or corrupt: fail closed
    }
  }

  ladderAcknowledged(): Promise<boolean> {
    const at = timeOf(this.approvals()?.ogLadder?.recordedAt);
    const age = at === undefined ? undefined : this.now() - at;
    return Promise.resolve(age !== undefined && age >= 0 && age <= LADDER_ACK_MAX_AGE_MS);
  }

  async lastRunConfirmed(host: string): Promise<boolean> {
    const marker = await this.getMarker(host);
    // No previous run on this host: nothing to confirm.
    if (!marker) return true;
    const confirmed = timeOf(this.approvals()?.ladderRunConfirmed?.[host]);
    return confirmed !== undefined && confirmed >= marker.lastRunAt;
  }

  getMarker(host: string): Promise<LadderMarker | undefined> {
    // Deferred so a corrupt file surfaces as a rejection, not a synchronous throw.
    return Promise.resolve().then(
      () => readJson<Record<string, LadderMarker>>(this.files.markers)?.[host],
    );
  }

  setMarker(host: string, marker: LadderMarker): Promise<void> {
    return Promise.resolve().then(() => {
      const all = readJson<Record<string, LadderMarker>>(this.files.markers) ?? {};
      writeJson(this.files.markers, { ...all, [host]: marker });
    });
  }

  appendAttempt(record: AttemptRecord): Promise<void> {
    // Fields are copied explicitly so nothing outside the record shape can reach the log.
    return Promise.resolve().then(() => {
      appendPrivateLine(
        this.files.attempts,
        JSON.stringify({
          timestamp: record.timestamp,
          operation: record.operation,
          profile: record.profile,
          host: record.host,
          ...(record.status === undefined ? {} : { status: record.status }),
          contentTypeClass: record.contentTypeClass,
          bodyClass: record.bodyClass,
          httpsGetCount: record.httpsGetCount,
        }),
      );
    });
  }

  private verdicts(): Verdict[] {
    return readJson<VerdictFile>(this.files.verdicts)?.verdicts ?? [];
  }

  getVerdict(host: string, family: string): Promise<Verdict | undefined> {
    return Promise.resolve().then(() =>
      this.verdicts().find((v) => v.host === host && v.family === family),
    );
  }

  putVerdict(verdict: Verdict): Promise<void> {
    return Promise.resolve().then(() => {
      const rest = this.verdicts().filter(
        (v) => !(v.host === verdict.host && v.family === verdict.family),
      );
      writeJson(this.files.verdicts, { verdicts: [...rest, verdict] });
    });
  }

  verdictAccepted(host: string, family: string): Promise<boolean> {
    const accepted = this.approvals()?.verdictAccepted;
    return Promise.resolve(Array.isArray(accepted) && accepted.includes(`${host}/${family}`));
  }
}

// One line for doctor. A missing file is "none recorded", not a failure; a corrupt file throws
// so the caller can report it.
export function summarizeVerdicts(paths: Pick<Paths, "configDir">): string {
  const verdicts = readJson<VerdictFile>(identityFiles(paths).verdicts)?.verdicts ?? [];
  if (verdicts.length === 0) return "none recorded";
  return verdicts.map((v) => `${v.host} ${v.family}: ${v.profile}`).join(", ");
}
