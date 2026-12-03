import type {
  AttemptRecord,
  IdentityStore,
  LadderMarker,
  Verdict,
} from "../../../lib/alexa-client/src/identity/index.js";

// TODO(P-001-T4.2): replace this stub with the file backed IdentityStore from
// src/gateway/client/identityStore.ts (0600 log, 0700 directory, live-halt and 24 hour marker
// checks) once T4.2 lands. Until then nothing is persisted and the ladder fails closed: it is
// never acknowledged and no earlier run is ever confirmed, unless a test says otherwise.
export interface MemoryStoreOptions {
  readonly halted?: boolean;
  readonly acknowledged?: boolean;
  readonly confirmed?: boolean;
}

export class MemoryIdentityStore implements IdentityStore {
  readonly attempts: AttemptRecord[] = [];
  readonly verdicts: Verdict[] = [];
  private readonly markers = new Map<string, LadderMarker>();

  constructor(private readonly options: MemoryStoreOptions = {}) {}

  isHalted(): Promise<boolean> {
    return Promise.resolve(this.options.halted === true);
  }
  ladderAcknowledged(): Promise<boolean> {
    return Promise.resolve(this.options.acknowledged === true);
  }
  lastRunConfirmed(): Promise<boolean> {
    return Promise.resolve(this.options.confirmed === true);
  }
  getMarker(host: string): Promise<LadderMarker | undefined> {
    return Promise.resolve(this.markers.get(host));
  }
  setMarker(host: string, marker: LadderMarker): Promise<void> {
    this.markers.set(host, marker);
    return Promise.resolve();
  }
  appendAttempt(record: AttemptRecord): Promise<void> {
    this.attempts.push(record);
    return Promise.resolve();
  }
  getVerdict(host: string, family: string): Promise<Verdict | undefined> {
    return Promise.resolve(this.verdicts.find((v) => v.host === host && v.family === family));
  }
  putVerdict(verdict: Verdict): Promise<void> {
    this.verdicts.push(verdict);
    return Promise.resolve();
  }
  verdictAccepted(): Promise<boolean> {
    return Promise.resolve(false);
  }
}
