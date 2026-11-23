// Constants, enums (as const objects, erasable by any transformer), interfaces and types.
// Imports nothing from the project and holds no runtime logic beyond constant tables.

export const VERSION = "0.1.0";

export const OpKind = {
  Read: "read",
  Write: "write",
  Destructive: "destructive",
} as const;
export type OpKind = (typeof OpKind)[keyof typeof OpKind];

export const ErrorCode = {
  Unknown: "UNKNOWN",
  AuthExpired: "AUTH_EXPIRED",
  EndpointRetired: "ENDPOINT_RETIRED",
  RateLimited: "RATE_LIMITED",
  ResponseShape: "RESPONSE_SHAPE",
  VerificationFailed: "VERIFICATION_FAILED",
  Config: "CONFIG",
  Usage: "USAGE",
} as const;
export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

export const SkipReason = {
  DryRun: "dry_run",
  DestructiveNeedsYes: "destructive_needs_yes",
  DestructiveNeedsConfirm: "destructive_needs_confirm",
} as const;
export type SkipReason = (typeof SkipReason)[keyof typeof SkipReason];

// Human readable text for each skip reason (kept identical to the pre-rewrite CLI output).
export const SKIP_MESSAGES: Record<SkipReason, string> = {
  [SkipReason.DryRun]: "Dry run (pass --yes to apply).",
  [SkipReason.DestructiveNeedsYes]: "Destructive operation requires --yes.",
  [SkipReason.DestructiveNeedsConfirm]:
    "Destructive operation requires --confirm <id>, typing the exact target id.",
};

export const VerifyKind = {
  DeviceAbsent: "deviceAbsent",
  GroupAbsent: "groupAbsent",
  // Re-read the group after a create or a member change and compare membership as a set.
  GroupMembership: "groupMembership",
  // Re-read the routine list after a create or edit: present with the intended name and status.
  RoutineSaved: "routineSaved",
  RoutineAbsent: "routineAbsent",
  NotificationAbsent: "notificationAbsent",
} as const;
export type VerifyKind = (typeof VerifyKind)[keyof typeof VerifyKind];

export const NotificationType = {
  Alarm: "Alarm",
  Timer: "Timer",
  Reminder: "Reminder",
} as const;
export type NotificationType = (typeof NotificationType)[keyof typeof NotificationType];

export const LOG_LEVELS = ["silent", "fatal", "error", "warn", "info", "debug", "trace"] as const;
export type LogLevel = (typeof LOG_LEVELS)[number];

// Amazon pins the Alexa web/app session to the account's home marketplace. Mismatching
// amazonPage (sign-in) vs alexaServiceHost (API calls) is the most common silent auth failure,
// so every region lives as one atomic bundle rather than loose flags.
export interface RegionBundle {
  amazonPage: string;
  baseAmazonPage: string;
  alexaServiceHost: string;
  acceptLanguage: string;
  amazonPageProxyLanguage: string;
}

export const REGIONS: Record<string, RegionBundle> = {
  "amazon.co.uk": {
    amazonPage: "amazon.co.uk",
    baseAmazonPage: "amazon.com", // alexa-cookie2: all "western" accounts proxy via amazon.com
    alexaServiceHost: "alexa.amazon.co.uk",
    acceptLanguage: "en-GB",
    amazonPageProxyLanguage: "en_GB",
  },
  "amazon.ie": {
    amazonPage: "amazon.ie",
    baseAmazonPage: "amazon.com",
    alexaServiceHost: "alexa.amazon.co.uk", // .ie accounts still use the UK Alexa service endpoint
    acceptLanguage: "en-GB",
    amazonPageProxyLanguage: "en_GB",
  },
  "amazon.com": {
    amazonPage: "amazon.com",
    baseAmazonPage: "amazon.com",
    alexaServiceHost: "alexa.amazon.com",
    acceptLanguage: "en-US",
    amazonPageProxyLanguage: "en_US",
  },
};

export const DEFAULT_REGION = "amazon.co.uk";
export const DEFAULT_PASS_ENTRY = "alexactl/session";
export const DEFAULT_PROXY_PORT = 3350;
export const DEFAULT_MIN_REQUEST_INTERVAL_MS = 600;
// Floor so a typo cannot disable rate limiting.
export const MIN_REQUEST_INTERVAL_FLOOR_MS = 100;
// One self-identifying token used everywhere. API calls send alexa-remote2's own app User-Agent
// followed by this postfix; the login flow sends this token as its whole User-Agent. Whether
// Amazon treats the login flow differently with it is untested (override with `userAgent`).
export const AGENT_TOKEN = "Agent/alexactl";
export const DEFAULT_LOGIN_USER_AGENT = AGENT_TOKEN;
export const DEFAULT_API_USER_AGENT_POSTFIX = AGENT_TOKEN;
export const DEFAULT_LOG_LEVEL: LogLevel = "warn";
export const DEFAULT_RETRY_ATTEMPTS = 3;
export const DEFAULT_RETRY_BASE_MS = 500;
export const DEFAULT_VERIFY_DELAY_MS = 3000;

export const AUTH_HINT =
  'Your Alexa session is missing or expired. Run "alexactl login" to re-authenticate.';

// ---- domain model ----

export type DeviceId = string;
export type EndpointId = string;
export type GroupId = string;
export type RoutineId = string;
export type NotificationId = string;

// Tri-state on purpose: a missing signal must never read as "online", because stale-device
// detection and deletion decisions are made on top of it.
export const Reachability = {
  Online: "online",
  Offline: "offline",
  Unknown: "unknown",
} as const;
export type Reachability = (typeof Reachability)[keyof typeof Reachability];

// Smart home only. `id` on Device is the endpoint id (amzn1.alexa.endpoint.*), the identifier
// the endpoint API uses; the legacy applianceId is kept because it carries the source prefix.
export interface SmartHomeDetails {
  endpointId: string;
  applianceId: string | undefined;
  manufacturerName: string | undefined;
  connectedVia: string | undefined;
  enablement: string | undefined;
  modelName: string | undefined;
  // True when Amazon registered the endpoint itself (Echo class); never a delete target.
  dmsBacked: boolean;
}

export interface Device {
  kind: "echo" | "smarthome";
  id: DeviceId;
  name: string | undefined;
  type: unknown;
  reachability: Reachability;
  room: string | null | undefined;
  smarthome?: SmartHomeDetails | undefined;
}

export const GroupSource = {
  Graphql: "graphql",
  // /api/phoenix/group is being retired by Amazon; kept only as a read fallback.
  PhoenixLegacy: "phoenix-legacy",
} as const;
export type GroupSource = (typeof GroupSource)[keyof typeof GroupSource];

// ADD and REMOVE are applied one id per call (a multi id delta has been seen to half apply while
// answering success). REPLACE sets the whole list and exists only on explicit request.
export const GroupMemberOperation = {
  Add: "ADD",
  Remove: "REMOVE",
  Replace: "REPLACE",
} as const;
export type GroupMemberOperation = (typeof GroupMemberOperation)[keyof typeof GroupMemberOperation];

export interface GroupMemberChange {
  operation: GroupMemberOperation;
  members: EndpointId[];
  // REPLACE that would drop a current member (Echo members included) is refused without this.
  allowRemoval?: boolean | undefined;
}

export interface Group {
  id: GroupId;
  name: string | undefined;
  memberIds: string[];
  source: GroupSource;
}

export interface Routine {
  id: RoutineId;
  name: string | null;
  status: string | undefined;
  // Raw Amazon object, kept so export and trigger can round-trip it unchanged.
  raw: unknown;
}

// alexactl's own, versioned description of a routine. It is independent of Amazon's read shape
// (object payloads) and write shape (JSON strings), and both directions are converted from and to
// it in src/gateway/wire/routineConvert.ts.
export interface PortableTrigger {
  skillId: string | null;
  type: string;
  // Decoded. Amazon wants it as a JSON string on write.
  payload: unknown;
}

export type PortableNode =
  | {
      kind: "action";
      type: string;
      skillId: string | null;
      operationPayload: Record<string, unknown>;
    }
  | { kind: "serial"; nodes: PortableNode[] };

export const RoutineStatus = { Enabled: "ENABLED", Disabled: "DISABLED" } as const;
export type RoutineStatus = (typeof RoutineStatus)[keyof typeof RoutineStatus];

export interface PortableRoutine {
  name: string;
  status: RoutineStatus;
  triggers: PortableTrigger[];
  sequence: PortableNode;
}

// `id` present: full replace of that routine (PUT). Absent: create (POST), never retried.
export interface RoutineDraft {
  id?: RoutineId;
  routine: PortableRoutine;
  // Routines with actions on locks, doors or security are refused unless this is set.
  allowSensitive?: boolean | undefined;
}

export interface Notification {
  id: NotificationId;
  type: string;
  deviceSerialNumber: string | undefined;
  status: string | undefined;
  label: string | null;
  raw: unknown;
}

export interface NotificationDraft {
  deviceSerialOrName: string;
  type: NotificationType;
  label: string;
  value: number;
}

// A request the adapter would send; printed before --yes so the operator can inspect it.
export interface PlannedRequest {
  method: string;
