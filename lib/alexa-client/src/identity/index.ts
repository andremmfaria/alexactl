// Identity module (plan D6, D-006). Deliberately NOT re-exported from src/index.ts: the ladder
// is not part of the published package (D-026). alexactl and tests import this entry directly.
export {
  AGENT_POSTFIX,
  LADDER_PROFILE_IDS,
  PROFILES,
  fullUserAgent,
  getProfile,
  headerProviderFor,
  profileForRequest,
} from "./profiles.js";
export type { IdentityProfile, ProfileId } from "./profiles.js";
export type {
  AttemptRecord,
  BodyClass,
  Clock,
  ContentTypeClass,
  IdentityStore,
  LadderMarker,
  Verdict,
} from "./store.js";
export { LADDER_BOUNDS, Ladder, bodyClassOf, selectProfile } from "./ladder.js";
export type {
  ClimbRequest,
  ClimbResult,
  LadderDeps,
  LadderState,
  RefuseReason,
  StopReason,
} from "./ladder.js";
