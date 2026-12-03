import { createHeaderProvider, type HeaderProvider, type HeaderRule } from "../runtime/headers.js";
import { P0_HEADER_RULES } from "../runtime/p0.js";

// Typed copy of the profile part of spec/profiles.yaml (plan D6, decision D-006). A test keeps it
// in sync with the file; nothing here reads files at runtime. Values are fixed constants: never
// randomized, never changed between requests of one run.

export type ProfileId = "P0-current" | "P1-ios-bridge" | "P2-ios-webview" | "P3-android-bridge";

export const AGENT_POSTFIX = "Agent/alexactl";

export interface IdentityProfile {
  readonly id: ProfileId;
  /** Documented base user agent, without the postfix. Null only for the disabled P3. */
  readonly userAgentBase: string | null;
  readonly enabled: boolean;
  readonly inLadder: boolean;
  readonly writesAllowed: boolean;
}

const IOS_BRIDGE_BASE =
  "AppleWebKit PitanguiBridge/2.2.595606.0-[HARDWARE=iPhone14_7][SOFTWARE=17.4.1][DEVICE=iPhone]";

export const PROFILES: readonly IdentityProfile[] = Object.freeze([
  {
    id: "P0-current",
    userAgentBase: IOS_BRIDGE_BASE,
    enabled: true,
    inLadder: false,
    writesAllowed: true,
  },
  {
    id: "P1-ios-bridge",
    userAgentBase: IOS_BRIDGE_BASE,
    enabled: true,
    inLadder: true,
    writesAllowed: false,
  },
  {
    id: "P2-ios-webview",
    userAgentBase: "AmazonWebView/Amazon Alexa/2.2.651540.0/iOS/18.3.1/iPhone",
    enabled: true,
    inLadder: true,
    writesAllowed: false,
  },
  {
    id: "P3-android-bridge",
    userAgentBase: null,
    enabled: false,
    inLadder: false,
    writesAllowed: false,
  },
]);

/** The rungs after the identical P0 retry, in fixed order. P3 is disabled so it is absent. */
export const LADDER_PROFILE_IDS: readonly ProfileId[] = Object.freeze(
  PROFILES.filter((p) => p.enabled && p.inLadder).map((p) => p.id),
);

export function getProfile(id: ProfileId): IdentityProfile {
  const p = PROFILES.find((x) => x.id === id);
  if (p === undefined) throw new Error(`unknown profile ${id}`);
  return p;
}

/** Full user agent: documented base plus the postfix (D-006 rule 2). Null for a disabled P3. */
export function fullUserAgent(id: ProfileId): string | null {
  const p = getProfile(id);
  return p.userAgentBase === null ? null : `${p.userAgentBase} ${AGENT_POSTFIX}`;
}

/**
 * Header provider for one profile. P0 sets no User-Agent because the transport (alexa-remote2)
 * builds it with the postfix already; P1 and P2 send the full string. A disabled profile has no
 * provider.
 */
export function headerProviderFor(
  id: ProfileId,
  rules: readonly HeaderRule[] = P0_HEADER_RULES,
): HeaderProvider {
  const p = getProfile(id);
  if (!p.enabled) throw new Error(`profile ${id} is disabled`);
  if (id === "P0-current") return createHeaderProvider({ rules });
  const ua = fullUserAgent(id);
  return createHeaderProvider({ rules, ...(ua !== null ? { userAgent: ua } : {}) });
}

/** Writes always use P0 (D-006 rule 6), whatever profile was asked for. */
export function profileForRequest(requested: ProfileId, write: boolean): ProfileId {
  if (!write) return requested;
  return "P0-current";
}
