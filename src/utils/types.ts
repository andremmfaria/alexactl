// Constants, enums (as const objects, erasable by any transformer), interfaces and types.
// Imports nothing from the project and holds no runtime logic beyond constant tables.

export const VERSION = "0.2.5";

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
export const DEFAULT_PROXY_TIMEOUT_MS = 600_000;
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
  // The Echo identity of a dms backed endpoint (legacyIdentifiers.dmsIdentifier). It is the join
  // key from an Echo device (serial, device type) to its endpoint id for group membership.
  dmsSerialNumber?: string | undefined;
  dmsDeviceType?: string | undefined;
}

// Extra getDevices fields kept for `devices show`. Every field is optional because Amazon sends
// null or omits them per device family.
export interface EchoDetails {
  softwareVersion: string | undefined;
  macAddress: string | undefined;
  // Amazon's device type code (for example A3C9PE6TNYLTCH), needed to deregister a device.
  deviceType: string | undefined;
  deviceTypeFriendlyName: string | undefined;
  capabilities: string[];
  // Serials of the other devices in a speaker group or stereo pair, as getDevices reports them.
  clusterMembers: string[];
  parentClusters: string[];
}

export interface Device {
  kind: "echo" | "smarthome";
  id: DeviceId;
  name: string | undefined;
  type: unknown;
  reachability: Reachability;
  // Names of the groups that list this device. Wire adapters leave it empty; the domain layer
  // fills it from the groups list (src/domain/deviceGroups.ts).
  groups: string[];
  smarthome?: SmartHomeDetails | undefined;
  echo?: EchoDetails | undefined;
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
  | { kind: "serial" | "parallel"; nodes: PortableNode[] };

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
  path: string;
  data?: string;
  experimental?: boolean;
  note?: string;
}

export type WriteOutcome<T> =
  { applied: true; result: T } | { applied: false; reason: SkipReason; preview: PlannedRequest[] };

// Raw API response for calls whose reply shape is not yet confirmed (experimental commands).
export type RawResult = unknown;

// ---- transport port ----

export interface TransportRequest {
  method: "GET" | "POST" | "PUT" | "DELETE";
  // Path on the Alexa API host, for example "/nexus/v1/graphql".
  path: string;
  body?: string;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

// Authenticated raw HTTP to Amazon, reusing the session of the library adapter. Adapters for one
// endpoint family (GraphQL, behaviors) depend on this port only, so they test offline with a fake.
// An implementation must NOT replay a non-GET request on its own: a duplicated write on a real
// account is worse than a failed one.
export interface Transport {
  request(req: TransportRequest): Promise<unknown>;
}

// ---- capability ports ----

export interface DeviceCapability {
  listDevices(): Promise<Device[]>;
  renameDevice(id: DeviceId, name: string): Promise<WriteOutcome<void>>;
  setVolume(id: DeviceId, level: number): Promise<WriteOutcome<void>>;
  setDoNotDisturb(id: DeviceId, on: boolean): Promise<WriteOutcome<void>>;
  speak(id: DeviceId, text: string, mode: "speak" | "announce"): Promise<WriteOutcome<void>>;
  forgetEndpoint(id: EndpointId): Promise<WriteOutcome<void>>;
  // Deregisters an Echo or app device by serial. `deviceType` is the type code of its Echo record.
  deregisterDevice(serial: DeviceId, deviceType: string): Promise<WriteOutcome<void>>;
}

export interface SmartHomeCapability {
  listGroups(): Promise<Group[]>;
  createGroup(name: string, members: EndpointId[]): Promise<WriteOutcome<RawResult>>;
  setGroupMembers(id: GroupId, change: GroupMemberChange): Promise<WriteOutcome<RawResult>>;
  deleteGroup(id: GroupId): Promise<WriteOutcome<void>>;
}

export interface RoutineCapability {
  listRoutines(): Promise<Routine[]>;
  getRoutine(id: RoutineId): Promise<Routine>;
  triggerRoutine(id: RoutineId, deviceId: DeviceId): Promise<WriteOutcome<void>>;
  saveRoutine(routine: RoutineDraft): Promise<WriteOutcome<RawResult>>;
  deleteRoutine(id: RoutineId): Promise<WriteOutcome<RawResult>>;
}

export interface NotificationCapability {
  listAlarmsAndTimers(): Promise<Notification[]>;
  createNotification(draft: NotificationDraft): Promise<WriteOutcome<RawResult>>;
  deleteNotification(id: NotificationId): Promise<WriteOutcome<void>>;
}

export interface AlexaGateway
  extends DeviceCapability, SmartHomeCapability, RoutineCapability, NotificationCapability {}

// Optional capability of an adapter chain: pure description of what a write would send.
export type Planner = (op: OperationName, args: unknown[]) => PlannedRequest[];

// ---- operation registry ----

export interface OperationMeta {
  kind: OpKind;
  verify?: VerifyKind;
  experimental?: boolean;
  // Record the target before a non-destructive write that can degrade it (member change, edit).
  // Destructive operations are always snapshotted.
  snapshot?: boolean;
}

// `satisfies Record<keyof AlexaGateway, ...>` makes the compiler fail when a gateway method is
// added without classifying it, so a new operation cannot silently skip the write guard.
export const OPERATIONS = {
  listDevices: { kind: OpKind.Read },
  renameDevice: { kind: OpKind.Write },
  setVolume: { kind: OpKind.Write },
  setDoNotDisturb: { kind: OpKind.Write },
  speak: { kind: OpKind.Write },
  forgetEndpoint: {
    kind: OpKind.Destructive,
    verify: VerifyKind.DeviceAbsent,
    experimental: true,
  },
  deregisterDevice: {
    kind: OpKind.Destructive,
    verify: VerifyKind.DeviceAbsent,
    experimental: true,
  },
  listGroups: { kind: OpKind.Read },
  createGroup: { kind: OpKind.Write, verify: VerifyKind.GroupMembership, experimental: true },
  setGroupMembers: {
    kind: OpKind.Write,
    verify: VerifyKind.GroupMembership,
    snapshot: true,
    experimental: true,
  },
  deleteGroup: {
    kind: OpKind.Destructive,
    verify: VerifyKind.GroupAbsent,
    experimental: true,
  },
  listRoutines: { kind: OpKind.Read },
  getRoutine: { kind: OpKind.Read },
  triggerRoutine: { kind: OpKind.Write },
  saveRoutine: {
    kind: OpKind.Write,
    verify: VerifyKind.RoutineSaved,
    snapshot: true,
    experimental: true,
  },
  deleteRoutine: {
    kind: OpKind.Destructive,
    verify: VerifyKind.RoutineAbsent,
    experimental: true,
  },
  listAlarmsAndTimers: { kind: OpKind.Read },
  createNotification: { kind: OpKind.Write },
  deleteNotification: { kind: OpKind.Destructive, verify: VerifyKind.NotificationAbsent },
} as const satisfies Record<keyof AlexaGateway, OperationMeta>;

export type OperationName = keyof typeof OPERATIONS;

export interface WriteFlags {
  yes?: boolean | undefined;
  dryRun?: boolean | undefined;
  // A destructive operation also needs the exact target id typed here, in addition to --yes.
  confirm?: string | undefined;
}

// Commands that reach Amazon through request shapes taken from other projects' source and never run
// against a live account. They print an EXPERIMENTAL warning on stderr and `doctor` lists them. A
// test keeps this list, the command help text and OPERATIONS[*].experimental in step.
export const EXPERIMENTAL_COMMANDS = [
  "devices delete",
  "groups create",
  "groups set-members",
  "groups delete",
  "routines import",
  "routines edit",
  "routines delete",
] as const;
