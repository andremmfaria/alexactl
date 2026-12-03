import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, test } from "@jest/globals";
import { load } from "js-yaml";
import * as barrel from "../src/index.js";
import {
  AGENT_POSTFIX,
  LADDER_BOUNDS,
  LADDER_PROFILE_IDS,
  Ladder,
  PROFILES,
  fullUserAgent,
  headerProviderFor,
  profileForRequest,
  selectProfile,
  type AttemptRecord,
  type Clock,
  type IdentityStore,
  type LadderMarker,
  type ProfileId,
  type Verdict,
} from "../src/identity/index.js";
import type { HttpRequest, HttpResponse, HttpTransport } from "../src/runtime/index.js";

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const HOST = "alexa.example.test";
const DAY = LADDER_BOUNDS.windowMs;

class FakeClock implements Clock {
  t = 1_000_000_000;
  sleeps: number[] = [];
  now(): number {
    return this.t;
  }
  sleep(ms: number): Promise<void> {
    this.sleeps.push(ms);
    this.t += ms;
    return Promise.resolve();
  }
}

class FakeStore implements IdentityStore {
  halted = false;
  acknowledged = true;
  confirmed = true;
  accepted = false;
  marker: LadderMarker | undefined;
  verdicts: Verdict[] = [];
  attempts: AttemptRecord[] = [];
  isHalted(): Promise<boolean> {
    return Promise.resolve(this.halted);
  }
  ladderAcknowledged(): Promise<boolean> {
    return Promise.resolve(this.acknowledged);
  }
  lastRunConfirmed(): Promise<boolean> {
    return Promise.resolve(this.confirmed);
  }
  getMarker(): Promise<LadderMarker | undefined> {
    return Promise.resolve(this.marker);
  }
  setMarker(_h: string, m: LadderMarker): Promise<void> {
    this.marker = m;
    return Promise.resolve();
  }
  appendAttempt(r: AttemptRecord): Promise<void> {
    this.attempts.push(r);
    return Promise.resolve();
  }
  getVerdict(_h: string, family: string): Promise<Verdict | undefined> {
    return Promise.resolve(this.verdicts.find((v) => v.family === family));
  }
  putVerdict(v: Verdict): Promise<void> {
    this.verdicts.push(v);
    return Promise.resolve();
  }
  verdictAccepted(): Promise<boolean> {
    return Promise.resolve(this.accepted);
  }
}

class FakeTransport implements HttpTransport {
  calls: HttpRequest[] = [];
  constructor(private readonly replies: (HttpResponse | Error)[]) {}
  request(req: HttpRequest): Promise<HttpResponse> {
    this.calls.push(req);
    const r = this.replies.shift() ?? { status: 403, body: "<html>no</html>" };
    return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
  }
}

const FORBIDDEN: HttpResponse = { status: 403, body: "<html><body>denied</body></html>" };
const GOOD: HttpResponse = { status: 200, body: { data: {} }, contentType: "application/json" };
const build = (profile: ProfileId): HttpRequest => ({
  method: "GET",
  host: HOST,
  path: "/api/x",
  headers: { "X-Profile": profile },
  idempotent: true,
});

let clock: FakeClock;
let store: FakeStore;
const make = (replies: (HttpResponse | Error)[]): { ladder: Ladder; transport: FakeTransport } => {
  const transport = new FakeTransport(replies);
  return { ladder: new Ladder({ transport, store, clock, host: HOST }), transport };
};
const climb = (
  ladder: Ladder,
  operation = "OpA",
  over: Partial<{ write: boolean; trigger: HttpResponse }> = {},
) =>
  ladder.climb({
    operation,
    family: "fam",
    write: over.write ?? false,
    trigger: over.trigger ?? FORBIDDEN,
    build,
  });

beforeEach(() => {
  clock = new FakeClock();
  store = new FakeStore();
});

describe("profiles", () => {
  test("typed constants match spec/profiles.yaml", () => {
    const doc = load(readFileSync(join(PKG, "spec", "profiles.yaml"), "utf8")) as {
      postfix: string;
      profiles: {
        id: string;
        userAgentBase: string | null;
        enabled: boolean;
        inLadder: boolean;
        writesAllowed: boolean;
      }[];
    };
    expect(AGENT_POSTFIX).toBe(doc.postfix);
    expect(PROFILES.map((p) => ({ ...p }))).toEqual(
      doc.profiles.map((p) => ({
        id: p.id,
        userAgentBase: p.userAgentBase,
        enabled: p.enabled,
        inLadder: p.inLadder,
        writesAllowed: p.writesAllowed,
      })),
    );
  });

  test("P3 is absent from the ladder and has no user agent", () => {
    expect(LADDER_PROFILE_IDS).toEqual(["P1-ios-bridge", "P2-ios-webview"]);
    expect(LADDER_PROFILE_IDS).not.toContain("P3-android-bridge");
    expect(fullUserAgent("P3-android-bridge")).toBeNull();
    expect(() => headerProviderFor("P3-android-bridge")).toThrow();
  });

  test("postfix is in every enabled profile and values are deterministic", () => {
    for (const p of PROFILES.filter((x) => x.enabled)) {
      const a = fullUserAgent(p.id);
      expect(a?.endsWith(` ${AGENT_POSTFIX}`)).toBe(true);
      expect(fullUserAgent(p.id)).toBe(a);
    }
    const ctx = {
      protocol: "rest" as const,
      operationId: "x",
      write: false,
      scope: "all" as const,
      credentials: { locale: () => "en-GB" },
    };
    const h1 = headerProviderFor("P2-ios-webview").headers(ctx);
    const h2 = headerProviderFor("P2-ios-webview").headers(ctx);
    expect(h1).toEqual(h2);
    expect(h1["User-Agent"]).toBe(fullUserAgent("P2-ios-webview"));
    expect(h1["Accept-Language"]).toBe("en-GB");
    expect(headerProviderFor("P0-current").headers(ctx)["User-Agent"]).toBeUndefined();
  });

  test("writes map to P0 only", () => {
    expect(profileForRequest("P2-ios-webview", true)).toBe("P0-current");
    expect(profileForRequest("P2-ios-webview", false)).toBe("P2-ios-webview");
  });
});

describe("ladder bounds", () => {
  test("climbs P0 retry, P1, P2 in order, 2s apart, one attempt each", async () => {
    const { ladder, transport } = make([FORBIDDEN, FORBIDDEN, FORBIDDEN]);
    const res = await climb(ladder);
    expect(res).toEqual({ status: "exhausted" });
    expect(transport.calls.map((c) => c.headers["X-Profile"])).toEqual([
      "P0-current",
      "P1-ios-bridge",
      "P2-ios-webview",
    ]);
    expect(clock.sleeps).toEqual([2000, 2000]);
    // a second climb for the same operation sends nothing more
    expect(await climb(ladder)).toEqual({ status: "exhausted" });
    expect(transport.calls).toHaveLength(3);
  });

  test("records a verdict and stops climbing on the first working profile", async () => {
    const { ladder, transport } = make([FORBIDDEN, GOOD]);
    const res = await climb(ladder);
    expect(res).toMatchObject({ status: "ok", profile: "P1-ios-bridge" });
    expect(transport.calls).toHaveLength(2);
    expect(store.verdicts).toEqual([
      { host: HOST, family: "fam", profile: "P1-ios-bridge", at: clock.now() },
    ]);
  });

  test("cap is exact: the 11th attempt is refused", async () => {
    const good: HttpResponse = GOOD;
    const replies: HttpResponse[] = [];
    const { ladder, transport } = make(replies);
    // each op: trigger trouble, P0 retry trouble? that would chain two ops of trouble.
    // Use a non trouble answer on the final rung of each op to reset the consecutive rule.
    let refused: string | undefined;
    for (let i = 0; i < 12 && refused === undefined; i += 1) {
      replies.push(FORBIDDEN, FORBIDDEN, good);
      const r = await ladder.climb({
        operation: `Op${String(i)}`,
        family: `f${String(i)}`,
        write: false,
        trigger: FORBIDDEN,
        build,
      });
      if (r.status === "refused") refused = r.reason;
    }
    expect(refused).toBe("attempt-cap");
    expect(ladder.attemptCount).toBe(LADDER_BOUNDS.maxAttemptsPerRun);
    expect(transport.calls).toHaveLength(LADDER_BOUNDS.maxAttemptsPerRun);
  });

  test("spacing only waits for the remainder of the 2 seconds", async () => {
    const { ladder } = make([GOOD, GOOD]);
    expect((await climb(ladder, "OpA")).status).toBe("ok");
    clock.t += 1500;
    expect((await climb(ladder, "OpB")).status).toBe("ok");
    expect(clock.sleeps).toEqual([500]);
  });

  test("429 stops the run and locks 24 hours", async () => {
    const { ladder, transport } = make([{ status: 429, body: {} }]);
    expect(await climb(ladder)).toEqual({ status: "stopped", reason: "rate-limited" });
    expect(store.marker?.lockedUntil).toBe(clock.now() + DAY);
    expect(await climb(ladder, "OpB")).toEqual({ status: "refused", reason: "run-stopped" });
    expect(transport.calls).toHaveLength(1);
  });

  test("429 as the trigger stops with no attempt", async () => {
    const { ladder, transport } = make([]);
    const r = await climb(ladder, "OpA", { trigger: { status: 429 } });
    expect(r).toEqual({ status: "stopped", reason: "rate-limited" });
    expect(transport.calls).toHaveLength(0);
  });

  test("captcha, login redirect and block pages stop the run", async () => {
    const cases: [HttpResponse, string][] = [
      [{ status: 200, body: "<html>Enter the CAPTCHA</html>" }, "captcha"],
      [{ status: 302, headers: { location: "https://x/ap/signin?a=1" } }, "login-redirect"],
      [{ status: 403, body: "<html>Automated access to this site</html>" }, "block-page"],
      [{ status: 403, body: "<html>see robots rules</html>" }, "block-page"],
      [{ status: 403, body: "<html>the Agent Terms apply</html>" }, "block-page"],
    ];
    for (const [reply, reason] of cases) {
      store = new FakeStore();
      const { ladder } = make([reply]);
      expect(await climb(ladder)).toEqual({ status: "stopped", reason });
      expect(store.marker?.lockedUntil).toBeDefined();
    }
  });

  test("two consecutive 403s on two different operations stop the run", async () => {
    const { ladder, transport } = make([FORBIDDEN, FORBIDDEN, FORBIDDEN]);
    expect(await climb(ladder, "OpA")).toEqual({ status: "exhausted" });
    // same operation repeating trouble is not the stop rule, a different one is
    expect(await climb(ladder, "OpB")).toEqual({
      status: "stopped",
      reason: "consecutive-trouble",
    });
    expect(transport.calls).toHaveLength(3);
  });

  test("two non JSON bodies on two different operations stop the run", async () => {
    const html: HttpResponse = { status: 200, body: "<html>sorry</html>" };
    const { ladder } = make([html, html, html]);
    await climb(ladder, "OpA", { trigger: html });
    expect(await climb(ladder, "OpB", { trigger: html })).toEqual({
      status: "stopped",
      reason: "consecutive-trouble",
    });
  });

  test("a good answer between operations resets the consecutive rule", async () => {
    const { ladder } = make([FORBIDDEN, GOOD, FORBIDDEN, GOOD]);
    expect((await climb(ladder, "OpA")).status).toBe("ok");
    expect((await climb(ladder, "OpB")).status).toBe("ok");
  });

  test("halt marker refuses, also mid run", async () => {
    store.halted = true;
    const { ladder, transport } = make([]);
    expect(await climb(ladder)).toEqual({ status: "refused", reason: "halt" });
    expect(transport.calls).toHaveLength(0);

    store.halted = false;
    const live = make([FORBIDDEN, FORBIDDEN]);
    store.halted = false;
    const first = await live.ladder.climb({
      operation: "OpA",
      family: "f",
      write: false,
      trigger: FORBIDDEN,
      build: (p) => {
        if (p === "P0-current") store.halted = true;
        return build(p);
      },
    });
    expect(first).toEqual({ status: "refused", reason: "halt" });
    expect(live.transport.calls).toHaveLength(1);
  });

  test("unaccepted OG-LADDER refuses", async () => {
    store.acknowledged = false;
    const { ladder, transport } = make([]);
    expect(await climb(ladder)).toEqual({ status: "refused", reason: "unacknowledged" });
    expect(transport.calls).toHaveLength(0);
    expect(store.marker).toBeUndefined();
  });

  test("writes never climb", async () => {
    const { ladder, transport } = make([]);
    expect(await climb(ladder, "OpA", { write: true })).toEqual({
      status: "refused",
      reason: "write",
    });
    expect(transport.calls).toHaveLength(0);
  });

  test("a healthy trigger does not climb", async () => {
    const { ladder, transport } = make([]);
    expect(await climb(ladder, "OpA", { trigger: GOOD })).toEqual({
      status: "refused",
      reason: "not-triggered",
    });
    expect(transport.calls).toHaveLength(0);
  });

  test("cross run budget: one run per host per 24 hours", async () => {
    store.marker = { lastRunAt: clock.now() - (DAY - 1000) };
    const { ladder, transport } = make([]);
    expect(await climb(ladder)).toEqual({ status: "refused", reason: "budget" });
    expect(transport.calls).toHaveLength(0);
  });

  test("after 24 hours the next run still needs the owner confirmation", async () => {
    store.marker = { lastRunAt: clock.now() - DAY - 1 };
    store.confirmed = false;
    const a = make([]);
    expect(await climb(a.ladder)).toEqual({ status: "refused", reason: "unconfirmed" });
    store.confirmed = true;
    const b = make([FORBIDDEN, GOOD]);
    expect((await climb(b.ladder)).status).toBe("ok");
    expect(store.marker?.lastRunAt).toBeGreaterThan(clock.now() - DAY);
  });

  test("a stop lock holds for 24 hours", async () => {
    store.marker = { lastRunAt: clock.now() - DAY - 10, lockedUntil: clock.now() + 5000 };
    const { ladder } = make([]);
    expect(await climb(ladder)).toEqual({ status: "refused", reason: "locked" });
  });

  test("attempt records carry classes and counts only", async () => {
    const secret: HttpResponse = {
      status: 403,
      body: "<html>SECRET-BODY</html>",
      headers: { "set-cookie": "SECRET-COOKIE" },
      contentType: "text/html",
    };
    const { ladder } = make([secret, GOOD]);
    await climb(ladder);
    expect(store.attempts).toHaveLength(2);
    expect(store.attempts[0]).toEqual({
      timestamp: expect.any(String),
      operation: "OpA",
      profile: "P0-current",
      host: HOST,
      status: 403,
      contentTypeClass: "html",
      bodyClass: "html",
      httpsGetCount: 1,
    });
    const text = JSON.stringify(store.attempts);
    expect(text).not.toContain("SECRET");
    expect(text).not.toContain("PitanguiBridge");
    expect(text).not.toContain(AGENT_POSTFIX);
  });

  test("a thrown transport error is recorded as an empty answer", async () => {
    const { ladder } = make([new Error("boom"), GOOD]);
    const r = await climb(ladder);
    expect(r).toMatchObject({ status: "ok", profile: "P1-ios-bridge" });
    expect(store.attempts[0]).toMatchObject({ bodyClass: "empty", contentTypeClass: "none" });
  });
});

describe("verdict use", () => {
  const verdict: Verdict = { host: HOST, family: "fam", profile: "P2-ios-webview", at: 1 };

  test("never applied without recorded acceptance", async () => {
    store.verdicts.push(verdict);
    store.accepted = false;
    expect(await selectProfile(store, HOST, "fam", false)).toBe("P0-current");
  });

  test("applied to reads after acceptance, never to writes", async () => {
    store.verdicts.push(verdict);
    store.accepted = true;
    expect(await selectProfile(store, HOST, "fam", false)).toBe("P2-ios-webview");
    expect(await selectProfile(store, HOST, "fam", true)).toBe("P0-current");
    expect(await selectProfile(store, HOST, "other", false)).toBe("P0-current");
  });

  test("a verdict naming P3 is ignored", async () => {
    store.verdicts.push({ ...verdict, profile: "P3-android-bridge" });
    store.accepted = true;
    expect(await selectProfile(store, HOST, "fam", false)).toBe("P0-current");
  });
});

describe("package barrel", () => {
  test("does not re-export ladder or identity symbols (D-026)", () => {
    const names = Object.keys(barrel);
    for (const n of [
      "Ladder",
      "LADDER_BOUNDS",
      "LADDER_PROFILE_IDS",
      "selectProfile",
      "headerProviderFor",
      "fullUserAgent",
      "PROFILES",
      "AGENT_POSTFIX",
      "profileForRequest",
    ]) {
      expect(names).not.toContain(n);
    }
    expect(names.filter((n) => /ladder|identity|profile/i.test(n))).toEqual([]);
  });

  test("index.ts source has no identity export line", () => {
    const src = readFileSync(join(PKG, "src", "index.ts"), "utf8");
    expect(src).not.toMatch(/identity/);
  });
});
