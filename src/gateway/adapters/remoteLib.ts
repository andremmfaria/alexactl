import AlexaRemote from "alexa-remote2";
import { z } from "zod";
import type { Config } from "../../utils/config.js";
import {
  AlexaError,
  AmbiguousForbiddenError,
  AuthExpiredError,
  EndpointRetiredError,
  RateLimitedError,
  ResponseShapeError,
  UsageError,
  errorMessage,
  looksLikeHtml,
} from "../../utils/errors.js";
import type { Logger } from "../../utils/logging.js";
import {
  AUTH_HINT,
  type AlexaGateway,
  ErrorCode,
  type Device,
  type Group,
  type GroupMemberChange,
  type Notification,
  type NotificationDraft,
  type OperationName,
  type PlannedRequest,
  type RawResult,
  type Routine,
  type RoutineDraft,
  type Transport,
  type WriteOutcome,
} from "../../utils/types.js";
import type { Session, SessionStore } from "../../session/sessionStore.js";
import { BehaviorsAdapter } from "./behaviors.js";
import { GraphqlAdapter } from "./graphql.js";
import { parseEchoDevices } from "../wire/echoDevices.js";
import { LIST_DEVICE_GROUPS_QUERY, parseGraphqlGroups, parseLegacyGroups } from "../wire/groups.js";
import { parseRoutines } from "../wire/routines.js";
import { parseEndpoints } from "../wire/smartHomeEndpoints.js";

// Structural view of the alexa-remote2 instance. It is a callback-style CJS library with
// methods looked up by name, so only the members used directly are typed.
export interface RemoteLike {
  init(config: Record<string, unknown>, callback: (err?: unknown) => void): void;
  // The library emits ("cookie", cookie, csrf, macDms); the arguments are not a session and are
  // ignored. The refreshed registration data lives in cookieData.
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  // Registration data alexa-remote2 keeps current (the same object as formerRegistrationData,
  // mutated in place): localCookie, refreshToken, loginCookie, csrf, macDms, tokenDate, ...
  cookieData?: Session;
  httpsGet(
    path: string,
    callback: (err: unknown, result: unknown) => void,
    flags?: Record<string, unknown>,
  ): void;
}

type Raw = Record<string, unknown>;
const rawObjects = z.array(z.looseObject({}));

const done: WriteOutcome<void> = { applied: true, result: undefined };

// The request alexa-remote2's deleteDevice sends. Both parts are required: an empty serial would
// turn the path into a collection delete.
function deregisterRequest(serial: string, deviceType: string): { path: string; data: string } {
  if (serial.trim() === "" || deviceType.trim() === "") {
    throw new UsageError("deregisterDevice needs the device serial and its device type code.");
  }
  return {
    path: `/api/devices/device/${encodeURIComponent(serial)}?deviceType=${encodeURIComponent(deviceType)}`,
    data: JSON.stringify({ deviceType }),
  };
}

function toRawList(value: unknown, endpoint: string): Raw[] {
  if (!Array.isArray(value)) return [];
  const parsed = rawObjects.safeParse(value);
  if (!parsed.success)
    throw new ResponseShapeError(endpoint, "expected a list of objects", parsed.error);
  return parsed.data;
}

// alexa-remote2 reports failures as Error or string with the HTTP status (sometimes) in the
// message, and passes the raw response body as the second callback argument when JSON parsing
// failed ("no JSON"). Classification uses the status in the message plus that body. A 403, or an
// HTML page where JSON was expected, is deliberately NOT treated as an expired session: it can
// also mean a retired endpoint or User-Agent filtering, so it becomes AmbiguousForbiddenError.
export function classifyLibError(err: unknown, body?: unknown, endpoint = "unknown"): AlexaError {
  if (err instanceof AlexaError) return err;
  const message = errorMessage(err);
  if (/\b401\b/.test(message)) return new AuthExpiredError(AUTH_HINT, err);
  if (/\b429\b|too many requests/i.test(message)) return new RateLimitedError(undefined, err);
  if (typeof body === "string" && /too many requests/i.test(body)) {
    return new RateLimitedError(undefined, err);
  }
  if (/\b403\b/.test(message)) return new AmbiguousForbiddenError(endpoint, "HTTP 403", err);
  if (looksLikeHtml(body)) {
    return new AmbiguousForbiddenError(endpoint, "HTML body where JSON was expected", err);
  }
  return new AlexaError(message, { cause: err });
}

// Init failures: only session-specific signals map to AuthExpired. The old catch-all regex also
// matched the bare words "login" and "auth", which blamed the session for unrelated errors.
function classifyInitError(err: unknown): AlexaError {
  if (err instanceof AlexaError) return err;
  const message = errorMessage(err);
  if (/\b403\b/.test(message)) return new AmbiguousForbiddenError("init", "HTTP 403", err);
  if (/\b401\b|csrf|cookie/i.test(message)) return new AuthExpiredError(AUTH_HINT, err);
  return new AlexaError(message, { cause: err });
}

export interface ConnectOptions {
  // False during a dry run: a cookie refresh is then not written back to the session store, so a
  // dry run leaves the pass entry untouched.
  persistSession?: boolean;
}

const nonEmpty = (value: unknown): value is string => typeof value === "string" && value !== "";

// A refreshed session is only worth persisting when it can still renew itself later.
function isCompleteSession(data: Session | undefined): data is Session {
  return (
    !!data &&
    nonEmpty(data.localCookie) &&
    nonEmpty(data.refreshToken) &&
    nonEmpty(data["loginCookie"])
  );
}

export class RemoteLibAdapter implements AlexaGateway {
  private readonly pendingSaves: Promise<void>[] = [];
  private readonly saveFailures: string[] = [];

  // Raw HTTP port for the adapters of single endpoint families (GraphQL writes). Every non-GET
  // request sets isRetry so alexa-remote2 does not replay it on a 503 or throttle answer: its own
  // single retry would apply to a POST too, and a duplicated write is worse than a failed one.
  readonly transport: Transport = {
    request: (req) =>
      this.raw(req.path, {
        method: req.method,
        ...(req.body === undefined ? {} : { data: req.body }),
        ...(req.headers ? { headers: req.headers } : {}),
        ...(req.timeoutMs === undefined ? {} : { timeout: req.timeoutMs }),
        ...(req.method === "GET" ? {} : { isRetry: true }),
      }),
  };
  private readonly graphql: GraphqlAdapter;
  private readonly behaviors: BehaviorsAdapter;

  constructor(private readonly remote: RemoteLike) {
    this.graphql = new GraphqlAdapter(this.transport, () => this.listGroups());
    this.behaviors = new BehaviorsAdapter(this.transport);
  }

  // Tracks a background session save so the process can wait for it before exiting.
  trackSessionSave(save: Promise<unknown>, logger: Logger): void {
    this.pendingSaves.push(
      save.then(
        () => undefined,
        (err: unknown) => {
          const message = errorMessage(err);
          this.saveFailures.push(message);
          logger.error({ err: message }, "failed to persist refreshed session");
        },
      ),
    );
  }

  // Waits for every tracked save and returns the failure messages (empty when all succeeded).
  async flushSessionSaves(): Promise<string[]> {
    await Promise.all(this.pendingSaves);
    return [...this.saveFailures];
  }

  // Connects with the stored session. Init failures that name 401, csrf or cookie are reported as
  // an auth problem; a 403 is ambiguous and anything else stays a plain error.
  static async connect(
    config: Config,
    store: SessionStore,
    logger: Logger,
    Ctor: new () => RemoteLike = AlexaRemote as unknown as new () => RemoteLike,
    options: ConnectOptions = {},
  ): Promise<RemoteLibAdapter> {
    const session = await store.load();
    if (!session) throw new AuthExpiredError();
    if (session.region && session.region !== config.region) {
      throw new AlexaError(
        `The stored session was captured for region ${session.region} but the active region is ${config.region}.`,
        {
          code: ErrorCode.Config,
          hint: `Use --region ${session.region}, or run "alexactl login" under ${config.region} to replace the session.`,
        },
      );
    }
    if (!session.region) {
      logger.warn("stored session has no recorded region; run alexactl login to record it");
    }

    const remote = new Ctor();
    // The library mutates formerRegistrationData (this session object) in place, so the values
    // to compare a refresh against are copied first.
    const before: { localCookie?: string; tokenDate?: unknown } = {
      localCookie: session.localCookie,
      tokenDate: session["tokenDate"],
    };
    const initConfig = {
      cookie: session.localCookie || session.cookie,
      formerRegistrationData: session,
      // With the stored macDms the library skips the cookie refresh while the tokens are under 24h
      // old; without it every start would refresh and rewrite the session.
      ...(session["macDms"] ? { macDms: session["macDms"] } : {}),
      acceptLanguage: config.acceptLanguage,
      amazonPage: config.amazonPage,
      baseAmazonPage: config.baseAmazonPage,
      alexaServiceHost: config.alexaServiceHost,
      userAgent: config.userAgent,
      apiUserAgentPostfix: config.apiUserAgentPostfix,
      useWsMqtt: false,
      cookieRefreshInterval: 12 * 60 * 60 * 1000,
      logger: () => undefined,
    };

    // alexa-remote2 renews the cookie internally and emits ("cookie", cookie, csrf, macDms); those
    // arguments are not a session. The refreshed data is read from remote.cookieData and saved only
    // when complete (it must keep refreshToken and loginCookie, or the next run needs an
    // interactive login). The library emits several times per refresh, so saves are coalesced into
    // one that reads cookieData at the end of the tick. Saves are tracked (not fire and forget) so
    // failures are surfaced and the process waits for them; a dry run writes nothing. The recorded
    // region is carried over.
    const adapter = new RemoteLibAdapter(remote);
    let scheduled = false;
    const persist = (): void => {
      if (scheduled) return;
      scheduled = true;
      adapter.trackSessionSave(
        new Promise<void>((resolve) => setImmediate(resolve)).then(async () => {
          scheduled = false;
          const data = remote.cookieData;
          // The library emits "cookie" for the initial cookie string we hand it, and skips the
          // refresh while the tokens are under 24h old. In both cases cookieData is still null:
          // there is no renewed registration to judge, which is not an incomplete session.
          if (data === null || data === undefined) return;
          // Nothing was renewed (the library skipped the refresh): leave the entry alone.
          if (
            data?.localCookie === before.localCookie &&
            data?.["tokenDate"] === before.tokenDate
          ) {
            return;
          }
          if (options.persistSession === false) {
            logger.info("session refresh not persisted (dry run)");
            return;
          }
          if (!isCompleteSession(data)) {
            logger.warn("refreshed session is incomplete; not persisted");
            return;
          }
          before.localCookie = data.localCookie;
          before.tokenDate = data["tokenDate"];
          await store.save({
            ...session,
            ...data,
            ...(session.region ? { region: session.region } : {}),
          });
        }),
        logger,
      );
    };
    // The listener goes on before init: the startup refresh emits while init runs, and the
    // listener used to be attached after it, so that refresh was never seen. persist() also runs
    // once after init in case the library mutated cookieData without emitting.
    remote.on("cookie", persist);

    await new Promise<void>((resolve, reject) => {
      remote.init(initConfig, (err) => {
        if (!err) return resolve();
        reject(classifyInitError(err));
      });
    });
    persist();

    return adapter;
  }

  private call<T = unknown>(method: string, ...args: unknown[]): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const fn = (this.remote as unknown as Record<string, unknown>)[method];
      if (typeof fn !== "function") {
        reject(new AlexaError(`alexa-remote2 has no method ${method}`));
        return;
      }
      Reflect.apply(fn, this.remote, [
        ...args,
        (err: unknown, result: T) =>
          err ? reject(classifyLibError(err, result, method)) : resolve(result),
      ]);
    });
  }

  // Some alexa-remote2 helpers (createNotificationObject) are synchronous builders.
  private callSync<T = unknown>(method: string, ...args: unknown[]): T {
    const fn = (this.remote as unknown as Record<string, unknown>)[method];
    return Reflect.apply(fn as (...a: unknown[]) => T, this.remote, args);
  }

  // Escape hatch for endpoints alexa-remote2 does not expose as a named method.
  private raw(path: string, flags: Record<string, unknown> = {}): Promise<RawResult> {
    return new Promise((resolve, reject) => {
      this.remote.httpsGet(
        path,
        (err, result) => (err ? reject(classifyLibError(err, result, path)) : resolve(result)),
        flags,
      );
    });
  }

  // ---- DeviceCapability ----

  async listDevices(): Promise<Device[]> {
    // getSmarthomeDevicesV2 returns the flat endpoints list; the deprecated getSmarthomeDevices
    // returns a nested object that is not an array, which used to leave the inventory empty.
    const [devices, endpoints] = await Promise.all([
      this.call<unknown>("getDevices"),
      this.call<unknown>("getSmarthomeDevicesV2"),
    ]);
    return [
      ...parseEchoDevices(devices, "getDevices"),
      ...parseEndpoints(endpoints, "getSmarthomeDevicesV2"),
    ];
  }

  async renameDevice(id: string, name: string): Promise<WriteOutcome<void>> {
    await this.call("renameDevice", id, name);
    return done;
  }

  async setVolume(id: string, level: number): Promise<WriteOutcome<void>> {
    await this.call("sendSequenceCommand", id, "volume", level);
    return done;
  }

  async setDoNotDisturb(id: string, on: boolean): Promise<WriteOutcome<void>> {
    await this.call("sendSequenceCommand", id, "deviceDoNotDisturb", Boolean(on));
    return done;
  }

  async speak(id: string, text: string, mode: "speak" | "announce"): Promise<WriteOutcome<void>> {
    await this.call(
      "sendSequenceCommand",
      id,
      mode === "announce" ? "announcement" : "speak",
      text,
    );
    return done;
  }

  // EXPERIMENTAL: GraphQL forgetEndpoint with the endpoint id. The phoenix DELETE the library
  // offers is not used, not even as a fallback (it can answer success without effect).
  forgetEndpoint(id: string): Promise<WriteOutcome<void>> {
    return this.graphql.forgetEndpoint(id);
  }

  // EXPERIMENTAL: DELETE /api/devices/device/<serial>?deviceType=<type>, the request behind
  // alexa-remote2's deleteDevice. It is sent with the type code from the inventory record instead
  // of the library's own lookup by serial or name, so the target is exactly what the operator saw.
  async deregisterDevice(serial: string, deviceType: string): Promise<WriteOutcome<void>> {
    const request = deregisterRequest(serial, deviceType);
    // isRetry: alexa-remote2 must not replay a delete on a 503 or throttle answer.
    await this.raw(request.path, {
      method: "DELETE",
      data: request.data,
      timeout: 30000,
      isRetry: true,
    });
    return done;
  }

  // ---- SmartHomeCapability ----

  // Read route (ADR: GraphQL first, legacy REST only as a read fallback). The legacy phoenix
  // route is being retired, so it is used only when the GraphQL read is refused or malformed,
  // and every group it returns is tagged source "phoenix-legacy".
  async listGroups(): Promise<Group[]> {
    try {
      const raw = await this.raw("/nexus/v1/graphql", {
        method: "POST",
        data: JSON.stringify({ query: LIST_DEVICE_GROUPS_QUERY }),
        timeout: 30000,
      });
      return parseGraphqlGroups(raw, "listDeviceGroups");
    } catch (err) {
      if (!(
        err instanceof ResponseShapeError ||
        err instanceof EndpointRetiredError ||
        err instanceof AmbiguousForbiddenError
      )) {
        throw err;
      }
      return parseLegacyGroups(
        await this.call<unknown>("getSmarthomeGroups"),
        "getSmarthomeGroups",
      );
    }
  }

  // EXPERIMENTAL: GraphQL createDeviceGroup, member ids are endpoint ids sent as a real array.
  createGroup(name: string, members: string[]): Promise<WriteOutcome<RawResult>> {
    return this.graphql.createGroup(name, members);
  }

  // EXPERIMENTAL: GraphQL updateDeviceGroup. ADD and REMOVE one id per call, REPLACE only when asked.
  setGroupMembers(id: string, change: GroupMemberChange): Promise<WriteOutcome<RawResult>> {
    return this.graphql.setGroupMembers(id, change);
  }

  // EXPERIMENTAL: GraphQL deleteDeviceGroup. The phoenix DELETE is not used, not even as a fallback.
  deleteGroup(id: string): Promise<WriteOutcome<void>> {
    return this.graphql.deleteGroup(id);
  }

  // ---- RoutineCapability ----

  async listRoutines(): Promise<Routine[]> {
    return parseRoutines(
      await this.call<unknown>("getAutomationRoutines"),
      "getAutomationRoutines",
    );
  }

  async getRoutine(id: string): Promise<Routine> {
    const routine = (await this.listRoutines()).find((r) => r.id === id);
    if (!routine) throw new UsageError(`No routine found matching "${id}".`);
    return routine;
  }

  async triggerRoutine(id: string, deviceId: string): Promise<WriteOutcome<void>> {
    const routine = await this.getRoutine(id);
    await this.call("executeAutomationRoutine", deviceId, routine.raw);
    return done;
  }

  // EXPERIMENTAL: create (no id) or full replace (id) on the non-v2 behaviors paths.
  saveRoutine(draft: RoutineDraft): Promise<WriteOutcome<RawResult>> {
    return this.behaviors.saveRoutine(draft);
  }

  // EXPERIMENTAL: DELETE on the non-v2 behaviors path.
  deleteRoutine(id: string): Promise<WriteOutcome<RawResult>> {
    return this.behaviors.deleteRoutine(id);
  }

  // ---- NotificationCapability ----

  async listAlarmsAndTimers(): Promise<Notification[]> {
    const notifications = await this.call<unknown>("getNotifications");
    return toRawList(notifications, "getNotifications")
      .filter((n) => ["Alarm", "Timer", "Reminder"].includes(n["type"] as string))
      .map((n) => ({
        id: n["id"] as string,
        type: n["type"] as string,
        deviceSerialNumber: n["deviceSerialNumber"] as string | undefined,
        status: n["status"] as string | undefined,
        label: ((n["reminderLabel"] || n["timerLabel"]) as string | undefined) ?? null,
        raw: n,
      }));
  }

  async createNotification(draft: NotificationDraft): Promise<WriteOutcome<RawResult>> {
    const notification = this.callSync(
      "createNotificationObject",
      draft.deviceSerialOrName,
      draft.type,
      draft.label,
      draft.value,
    );
    if (!notification) {
      throw new UsageError(`Unknown device or serial number: ${draft.deviceSerialOrName}`);
    }
    const result = await this.call("setNotification", notification);
    return { applied: true, result };
  }

  async deleteNotification(id: string): Promise<WriteOutcome<void>> {
    const all = await this.call<unknown>("getNotifications");
    const found = toRawList(all, "getNotifications").find((n) => n["id"] === id);
    if (!found) throw new UsageError(`No alarm/timer/reminder found with id "${id}".`);
    await this.call("deleteNotification", found);
    return done;
  }

  // Pure description of the raw requests a write would send (printed before --yes).
  plan = (op: OperationName, args: unknown[]): PlannedRequest[] => {
    switch (op) {
      case "deregisterDevice": {
        const request = deregisterRequest(String(args[0]), String(args[1]));
        return [{ method: "DELETE", ...request, experimental: true }];
      }
      case "forgetEndpoint":
      case "createGroup":
      case "setGroupMembers":
      case "deleteGroup":
        return this.graphql.plan(op, args);
      case "saveRoutine":
      case "deleteRoutine":
        return this.behaviors.plan(op, args);
      default:
        return [];
    }
  };
}
