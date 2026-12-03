import type { HttpRequest, HttpResponse, HttpTransport } from "../runtime/types.js";
import { LADDER_PROFILE_IDS, type ProfileId } from "./profiles.js";
import type { BodyClass, Clock, ContentTypeClass, IdentityStore, AttemptRecord } from "./store.js";

// Bounded identity ladder (plan D6 rules 5 to 7, decision D-006). Reads only, opt in, never
// exported from the package index (D-026). The state machine is per run: build one `Ladder`
// per run and per host.

export const LADDER_BOUNDS = Object.freeze({
  /** Minimum spacing between ladder attempts, on top of the limiter. */
  minSpacingMs: 2000,
  /** Ladder attempts per run across all operations. */
  maxAttemptsPerRun: 10,
  /** One ladder run per host per this window, and the lock after a stop. */
  windowMs: 24 * 60 * 60 * 1000,
});

export type StopReason =
  "rate-limited" | "captcha" | "login-redirect" | "block-page" | "consecutive-trouble";

export type RefuseReason =
  | "write"
  | "halt"
  | "unacknowledged"
  | "locked"
  | "budget"
  | "unconfirmed"
  | "run-stopped"
  | "attempt-cap"
  | "not-triggered";

export type LadderState = "idle" | "active" | "stopped";

export type ClimbResult =
  | { readonly status: "ok"; readonly profile: ProfileId; readonly response: HttpResponse }
  | { readonly status: "exhausted" }
  | { readonly status: "stopped"; readonly reason: StopReason }
  | { readonly status: "refused"; readonly reason: RefuseReason };

export interface ClimbRequest {
  readonly operation: string;
  /** Operation family, the key of the verdict. */
  readonly family: string;
  readonly write: boolean;
  /** The answer that triggered the climb (the normal P0 read). */
  readonly trigger: HttpResponse;
  /** Builds the same request under the given profile (headers from the profile provider). */
  readonly build: (profile: ProfileId) => HttpRequest;
}

export interface LadderDeps {
  readonly transport: HttpTransport;
  readonly store: IdentityStore;
  readonly clock: Clock;
  readonly host: string;
}

export function bodyClassOf(res: HttpResponse): BodyClass {
  const b = res.body;
  if (b === undefined || b === null || b === "") return "empty";
  if (typeof b !== "string") return "json";
  return /<\s*(!doctype|html|head|body)/i.test(b) ? "html" : "text";
}

function contentTypeClassOf(res: HttpResponse): ContentTypeClass {
  const ct = res.contentType?.toLowerCase();
  if (ct === undefined || ct === "") return "none";
  if (ct.includes("json")) return "json";
  if (ct.includes("html")) return "html";
  if (ct.startsWith("text/")) return "text";
  return "other";
}

/** Trouble is a 403 or a non JSON body where JSON was expected. A 403 with a JSON body counts. */
function isTrouble(res: HttpResponse): boolean {
  if (res.status === 403) return true;
  const c = bodyClassOf(res);
  return c === "html" || c === "text";
}

function stopReasonOf(res: HttpResponse): StopReason | undefined {
  if (res.status === 429) return "rate-limited";
  const loc = (res.headers?.["location"] ?? res.headers?.["Location"] ?? "").toLowerCase();
  const text = typeof res.body === "string" ? res.body.toLowerCase() : "";
  if (text.includes("captcha")) return "captcha";
  if (
    (res.status !== undefined &&
      res.status >= 300 &&
      res.status < 400 &&
      loc.includes("/ap/signin")) ||
    text.includes("/ap/signin")
  ) {
    return "login-redirect";
  }
  if (
    text.includes("automated access") ||
    text.includes("robots") ||
    text.includes("agent terms")
  ) {
    return "block-page";
  }
  return undefined;
}

export class Ladder {
  private state: LadderState = "idle";
  private attempts = 0;
  private lastAttemptAt: number | undefined;
  private lastAnswer: { readonly operation: string; readonly trouble: boolean } | undefined;
  private readonly tried = new Map<string, Set<ProfileId>>();
  private stopReason: StopReason | undefined;

  constructor(private readonly deps: LadderDeps) {}

  get currentState(): LadderState {
    return this.state;
  }
  get attemptCount(): number {
    return this.attempts;
  }
  get stoppedBecause(): StopReason | undefined {
    return this.stopReason;
  }

  async climb(req: ClimbRequest): Promise<ClimbResult> {
    const { store, clock, host } = this.deps;
    // D-006 rule 6: writes never climb, never use a non P0 profile.
    if (req.write) return { status: "refused", reason: "write" };
    if (this.state === "stopped") return { status: "refused", reason: "run-stopped" };
    if (await store.isHalted()) return { status: "refused", reason: "halt" };
    if (!(await store.ladderAcknowledged())) return { status: "refused", reason: "unacknowledged" };

    const stop = await this.observe(req.operation, req.trigger);
    if (stop !== undefined) return stop;
    if (!isTrouble(req.trigger)) return { status: "refused", reason: "not-triggered" };

    if (this.state === "idle") {
      const refusal = await this.openRun();
      if (refusal !== undefined) return refusal;
    }

    const tried = this.tried.get(req.operation) ?? new Set<ProfileId>();
    this.tried.set(req.operation, tried);
    // First rung is the identical P0 retry (transient versus persistent), then the fixed ladder.
    const sequence: readonly ProfileId[] = ["P0-current", ...LADDER_PROFILE_IDS];
    for (const profile of sequence) {
      if (tried.has(profile)) continue;
      if (this.attempts >= LADDER_BOUNDS.maxAttemptsPerRun) {
        return { status: "refused", reason: "attempt-cap" };
      }
      // A kill switch dropped mid run must stop the next attempt too.
      if (await store.isHalted()) return { status: "refused", reason: "halt" };
      if (this.lastAttemptAt !== undefined) {
        const wait = this.lastAttemptAt + LADDER_BOUNDS.minSpacingMs - clock.now();
        if (wait > 0) await clock.sleep(wait);
      }
      tried.add(profile);
      this.attempts += 1;
      this.lastAttemptAt = clock.now();
      const request = req.build(profile);
      let response: HttpResponse;
      let threw = false;
      let count = 0;
      const counting: HttpTransport = {
        request: (r) => {
          count += 1;
          return this.deps.transport.request(r);
        },
      };
      try {
        response = await counting.request(request);
      } catch {
        // A thrown transport error is not an answer: record it as an empty one and carry on.
        response = {};
        threw = true;
      }
      const record: AttemptRecord = {
        timestamp: new Date(clock.now()).toISOString(),
        operation: req.operation,
        profile,
        host,
        ...(response.status !== undefined ? { status: response.status } : {}),
        contentTypeClass: contentTypeClassOf(response),
        bodyClass: bodyClassOf(response),
        httpsGetCount: count,
      };
      await store.appendAttempt(record);

      const stopped = await this.observe(req.operation, response);
      if (stopped !== undefined) return stopped;
      const failedStatus = response.status !== undefined && response.status >= 400;
      if (!threw && !isTrouble(response) && !failedStatus) {
        await store.putVerdict({ host, family: req.family, profile, at: clock.now() });
        return { status: "ok", profile, response };
      }
    }
    return { status: "exhausted" };
  }

  /** Feeds one answer into the stop rules. Returns a stop result when the run must end. */
  private async observe(operation: string, res: HttpResponse): Promise<ClimbResult | undefined> {
    const direct = stopReasonOf(res);
    const trouble = isTrouble(res);
    let reason = direct;
    if (
      reason === undefined &&
      trouble &&
      this.lastAnswer?.trouble === true &&
      this.lastAnswer.operation !== operation
    ) {
      reason = "consecutive-trouble";
    }
    this.lastAnswer = { operation, trouble };
    if (reason === undefined) return undefined;
    await this.stop(reason);
    return { status: "stopped", reason };
  }

  private async stop(reason: StopReason): Promise<void> {
    this.state = "stopped";
    this.stopReason = reason;
    const now = this.deps.clock.now();
    await this.deps.store.setMarker(this.deps.host, {
      lastRunAt: now,
      lockedUntil: now + LADDER_BOUNDS.windowMs,
    });
  }

  private async openRun(): Promise<ClimbResult | undefined> {
    const { store, clock, host } = this.deps;
    const now = clock.now();
    const marker = await store.getMarker(host);
    if (marker !== undefined) {
      if (marker.lockedUntil !== undefined && now < marker.lockedUntil) {
        return { status: "refused", reason: "locked" };
      }
      if (now - marker.lastRunAt < LADDER_BOUNDS.windowMs) {
        return { status: "refused", reason: "budget" };
      }
      if (!(await store.lastRunConfirmed(host))) {
        return { status: "refused", reason: "unconfirmed" };
      }
    }
    await store.setMarker(host, { lastRunAt: now });
    this.state = "active";
    return undefined;
  }
}

/**
 * Which profile a normal request uses. P0 unless the owner accepted a verdict for this host and
 * family; writes always get P0 (D-006 rules 6 and 7). Normal reads never climb.
 */
export async function selectProfile(
  store: IdentityStore,
  host: string,
  family: string,
  write: boolean,
): Promise<ProfileId> {
  if (write) return "P0-current";
  const verdict = await store.getVerdict(host, family);
  if (verdict === undefined) return "P0-current";
  if (!(await store.verdictAccepted(host, family))) return "P0-current";
  if (verdict.profile !== "P0-current" && !LADDER_PROFILE_IDS.includes(verdict.profile)) {
    return "P0-current";
  }
  return verdict.profile;
}
