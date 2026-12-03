import { z } from "zod";
import { CONFIDENCE_LABELS } from "./labels.js";
import { ID_PATTERN, NOTE_MAX, REF_PATTERN } from "./model.js";

// Identity profiles (plan D6, decision D-006). A profile is a named, immutable bundle of
// user agent text and header names. Everything is data: nothing here is evaluated, and the
// validator reports paths and issue codes only.

export const PROFILE_IDS = [
  "P0-current",
  "P1-ios-bridge",
  "P2-ios-webview",
  "P3-android-bridge",
] as const;
export const UA_FORMATS = [
  "transport-default",
  "ios-bridge",
  "ios-webview",
  "android-bridge",
] as const;
export const PROFILE_EVIDENCE_SOURCES = [
  "spec-section",
  "callsite",
  "research-doc",
  "repo-file",
] as const;
export const HEADER_VALUE_KINDS = [
  "constant",
  "cookie-copy",
  "random-uuid",
  "session-locale",
  "device-timezone",
] as const;
// D-006 rule 2: the postfix is in every profile. It is a literal so a profile cannot drop it.
export const AGENT_POSTFIX = "Agent/alexactl";

const id = z.string().regex(ID_PATTERN);
const noControl = (s: string): boolean =>
  [...s].every((ch) => {
    const code = ch.codePointAt(0) ?? 0;
    return code >= 0x20 && code !== 0x7f;
  });
const text = z.string().min(1).max(200).refine(noControl);
const note = z.string().max(NOTE_MAX).refine(noControl);

const profileEvidenceSchema = z.strictObject({
  id,
  source: z.enum(PROFILE_EVIDENCE_SOURCES),
  ref: z.string().regex(REF_PATTERN),
});

export const profileSchema = z
  .strictObject({
    id: z.enum(PROFILE_IDS),
    // Only P1 and P2 override the transport user agent. P0 keeps what the transport builds.
    format: z.enum(UA_FORMATS),
    userAgentBase: text.nullable(),
    // Bracket keys of a format with no recorded real example (P3). Keys only, never values.
    bracketKeys: z.array(z.string().regex(/^[A-Z]{2,16}$/)).optional(),
    postfix: z.literal(AGENT_POSTFIX),
    enabled: z.boolean(),
    inLadder: z.boolean(),
    writesAllowed: z.boolean(),
    evidence: z.array(profileEvidenceSchema).min(1),
    note: note.optional(),
  })
  .superRefine((p, ctx) => {
    const bad = (path: string, message: string): void => {
      ctx.addIssue({ code: "custom", path: [path], message });
    };
    if (p.userAgentBase !== null && p.userAgentBase.includes(AGENT_POSTFIX)) {
      bad("userAgentBase", "base must not carry the postfix");
    }
    if (p.id === "P3-android-bridge") {
      if (p.enabled || p.inLadder) bad("enabled", "P3 is disabled and not in the ladder");
      if (p.userAgentBase !== null) bad("userAgentBase", "P3 has no documented real example");
      if (p.bracketKeys === undefined || p.bracketKeys.length === 0) {
        bad("bracketKeys", "P3 records the bracket keys");
      }
    } else if (p.userAgentBase === null) {
      bad("userAgentBase", "enabled profiles need a documented base");
    }
    if (p.writesAllowed && p.id !== "P0-current") bad("writesAllowed", "only P0 may write");
    if (p.id === "P0-current" && p.inLadder) bad("inLadder", "P0 is the start, not a rung");
  });

export const headerSchema = z
  .strictObject({
    name: z.string().regex(/^[A-Za-z][A-Za-z0-9-]{0,63}$/),
    valueKind: z.enum(HEADER_VALUE_KINDS),
    value: text.optional(),
    scope: z.enum(["all", "routines"]),
    label: z.enum(CONFIDENCE_LABELS),
    evidence: z.array(profileEvidenceSchema).min(1),
    note: note.optional(),
  })
  .superRefine((h, ctx) => {
    if ((h.valueKind === "constant") !== (h.value !== undefined)) {
      ctx.addIssue({ code: "custom", path: ["value"], message: "value only for constant" });
    }
  });

export const profilesDocSchema = z
  .strictObject({
    schemaVersion: z.literal(1),
    postfix: z.literal(AGENT_POSTFIX),
    profiles: z.array(profileSchema),
    headers: z.array(headerSchema),
  })
  .superRefine((d, ctx) => {
    const ids = d.profiles.map((p) => p.id);
    if (ids.join() !== PROFILE_IDS.join()) {
      ctx.addIssue({ code: "custom", path: ["profiles"], message: "the four profiles in order" });
    }
    const names = new Set<string>();
    d.headers.forEach((h, i) => {
      const key = h.name.toLowerCase();
      if (names.has(key)) {
        ctx.addIssue({ code: "custom", path: ["headers", i, "name"], message: "duplicate header" });
      }
      names.add(key);
    });
  });

export type Profile = z.infer<typeof profileSchema>;
export type ProfileHeader = z.infer<typeof headerSchema>;
export type ProfilesDoc = z.infer<typeof profilesDocSchema>;
