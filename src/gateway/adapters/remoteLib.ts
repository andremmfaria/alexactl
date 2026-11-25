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
// methods looked up by name, so only the three members used directly are typed.
export interface RemoteLike {
  init(config: Record<string, unknown>, callback: (err?: unknown) => void): void;
  on(event: string, listener: (cookie: string, csrf: string, former?: Session) => void): unknown;
  httpsGet(
    path: string,
    callback: (err: unknown, result: unknown) => void,
    flags?: Record<string, unknown>,
  ): void;
}

type Raw = Record<string, unknown>;
const rawObjects = z.array(z.looseObject({}));

const done: WriteOutcome<void> = { applied: true, result: undefined };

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
    const initConfig = {
      cookie: session.localCookie || session.cookie,
      formerRegistrationData: session,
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

    await new Promise<void>((resolve, reject) => {
      remote.init(initConfig, (err) => {
        if (!err) return resolve();
        reject(classifyInitError(err));
      });
    });

    // alexa-remote2 renews the cookie internally; persist it so the next process need not log in.
    // Saves are tracked (not fire and forget) so failures are surfaced and the process waits for
    // them; during a dry run nothing is written. The recorded region is carried over.
    const adapter = new RemoteLibAdapter(remote);
    remote.on("cookie", (_cookie, _csrf, former) => {
      if (!former) return;
      if (options.persistSession === false) {
        logger.info("session refresh not persisted (dry run)");
