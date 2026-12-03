import type { Credentials } from "./types.js";

export interface HeaderContext {
  readonly protocol: "graphql" | "rest";
  readonly operationId: string;
  readonly write: boolean;
  /** `routines` for the /api/behaviors family, otherwise `all`. */
  readonly scope: "all" | "routines";
  readonly credentials: Pick<Credentials, "locale" | "timezoneId">;
}

/**
 * Identity hook (D6). Returns identity headers only. The runtime strips Cookie and csrf, folds
 * any user agent key to the exact `User-Agent`, and sets x-amzn-RequestId itself.
 */
export interface HeaderProvider {
  headers(ctx: HeaderContext): Record<string, string>;
}

export type HeaderValueKind =
  "constant" | "cookie-copy" | "random-uuid" | "session-locale" | "device-timezone";

export interface HeaderRule {
  readonly name: string;
  readonly valueKind: HeaderValueKind;
  readonly value?: string;
  readonly scope: "all" | "routines";
}

/**
 * Builds a provider from profile data. `userAgent` is the full string for a profile that
 * overrides it (base plus the Agent/alexactl postfix); leave it out for P0 so the transport keeps
 * its own. cookie-copy (csrf) and random-uuid (request id) rules are owned by the transport and
 * the runtime respectively, so they are skipped here.
 */
export function createHeaderProvider(opts: {
  readonly rules: readonly HeaderRule[];
  readonly userAgent?: string;
}): HeaderProvider {
  return {
    headers(ctx) {
      const out: Record<string, string> = {};
      if (opts.userAgent !== undefined) out["User-Agent"] = opts.userAgent;
      for (const r of opts.rules) {
        if (r.scope === "routines" && ctx.scope !== "routines") continue;
        let v: string | undefined;
        if (r.valueKind === "constant") v = r.value;
        else if (r.valueKind === "session-locale") v = ctx.credentials.locale?.();
        else if (r.valueKind === "device-timezone") v = ctx.credentials.timezoneId?.();
        if (v !== undefined && v !== "") out[r.name] = v;
      }
      return out;
    },
  };
}

const TRANSPORT_OWNED = new Set(["cookie", "csrf", "x-amzn-requestid"]);

/** Drops transport and runtime owned names and folds the user agent key (T0.4 doubt 5). */
export function sanitizeHeaders(h: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(h)) {
    const lk = k.toLowerCase();
    if (TRANSPORT_OWNED.has(lk)) continue;
    out[lk === "user-agent" ? "User-Agent" : k] = v;
  }
  return out;
}

/**
 * For transports that talk HTTP themselves (a later FetchTransport): adds Cookie and the csrf
 * double submit header from Credentials. The alexa-remote2 bridge does not use this.
 */
export function applyTransportHeaders(
  headers: Readonly<Record<string, string>>,
  creds: Pick<Credentials, "cookie" | "csrf">,
): Record<string, string> {
  return { ...headers, Cookie: creds.cookie(), csrf: creds.csrf() };
}
