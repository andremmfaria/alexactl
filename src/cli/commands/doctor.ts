import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  KEYRING_SERVICE,
  chooseKeyProvider,
  keyringAccountFor,
  keyringProvider,
  type KeyProvider,
} from "../../session/keyProvider.js";
import { isLazySessionStore } from "../../session/lazySessionStore.js";
import { probeWithTimeout, type StoreSelectionInfo } from "../../session/selectStore.js";
import { checkGroups } from "../../domain/groupCheck.js";
import { summarizeVerdicts } from "../../gateway/client/identityStore.js";
import { librarySelfCheck } from "../../gateway/client/selfCheck.js";
import { resolvePaths, type Paths } from "../../utils/paths.js";
import { configSources, type Config } from "../../utils/config.js";
import {
  AmbiguousForbiddenError,
  AuthExpiredError,
  EndpointRetiredError,
  ResponseShapeError,
  errorMessage,
} from "../../utils/errors.js";
import type { SessionStore } from "../../session/sessionStore.js";
import {
  EXPERIMENTAL_COMMANDS,
  GroupSource,
  OPERATIONS,
  type AlexaGateway,
  type Device,
  type Group,
  type OperationMeta,
  type OperationName,
} from "../../utils/types.js";
import type { Renderer } from "../render.js";

export const CheckStatus = {
  Ok: "ok",
  Warn: "warn",
  Fail: "fail",
  Skipped: "skipped",
  // Online probes: the response no longer matches the zod wire schema.
  Drift: "drift",
  // Online probes: the session was rejected.
  Auth: "auth",
  // Online probes: Amazon refused the request (retired endpoint or ambiguous 403).
  Rejected: "rejected",
  Error: "error",
} as const;
export type CheckStatus = (typeof CheckStatus)[keyof typeof CheckStatus];

export interface Check {
  name: string;
  status: CheckStatus;
  detail: string;
}

export interface DoctorReport {
  online: boolean;
  checks: Check[];
  ok: boolean;
}

export function experimentalOperations(): OperationName[] {
  return (Object.keys(OPERATIONS) as OperationName[]).filter(
    (op) => (OPERATIONS[op] as OperationMeta).experimental === true,
  );
}

const PASSING = new Set<CheckStatus>([CheckStatus.Ok, CheckStatus.Warn, CheckStatus.Skipped]);

// Mirrors "engines.node" in package.json.
export const MIN_NODE: readonly [number, number] = [22, 18];

export function nodeVersionOk(version: string, min: readonly [number, number] = MIN_NODE): boolean {
  const [major = 0, minor = 0] = version.replace(/^v/, "").split(".").map(Number);
  return major > min[0] || (major === min[0] && minor >= min[1]);
}

export interface DoctorContext {
  // Present when the config loaded; otherwise `configError` explains why not.
  config: Config | undefined;
  configError?: string | undefined;
  store: SessionStore | undefined;
  render: Renderer;
  // Present only with --online. Doctor calls read operations on it and nothing else.
  gateway?: AlexaGateway | undefined;
  // Set when --online was requested but connecting failed.
  connectError?: unknown;
  online: boolean;
  nodeVersion?: string;
  now?: () => Date;
  // How long to wait for the stored session to load before reporting a failed check.
  loadTimeoutMs?: number;
  // Everything below defaults to the real process and exists so tests can inject.
  env?: NodeJS.ProcessEnv;
  paths?: Paths;
  platform?: NodeJS.Platform;
  arch?: string;
  home?: string;
  makeKeys?: () => KeyProvider;
  // True when the OS keyring already holds a session key (used to flag env shadowing it).
  keyringHasKey?: () => Promise<boolean>;
  keyFileMode?: (file: string) => number;
  // Mode bits of an existing path, or null when it does not exist.
  pathMode?: (target: string) => number | null;
}

const KEY_PROBE_TIMEOUT_MS = 5000;
const SESSION_LOAD_TIMEOUT_MS = 10_000;

// The abandoned call cannot be cancelled; the CLI exits explicitly once output has flushed.
async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () =>
        reject(new Error(`${what} did not answer within ${Math.round(timeoutMs / 1000)} seconds`)),
      timeoutMs,
    );
    timer.unref();
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

function probeStatus(err: unknown): { status: CheckStatus; detail: string } {
  const detail = errorMessage(err);
  if (err instanceof ResponseShapeError) return { status: CheckStatus.Drift, detail };
  if (err instanceof AuthExpiredError) return { status: CheckStatus.Auth, detail };
  if (err instanceof AmbiguousForbiddenError || err instanceof EndpointRetiredError) {
    return { status: CheckStatus.Rejected, detail };
  }
  return { status: CheckStatus.Error, detail };
}

async function probe(
  name: string,
  run: () => Promise<{ status?: CheckStatus; detail: string }>,
): Promise<Check> {
  try {
    const result = await run();
    return { name, status: result.status ?? CheckStatus.Ok, detail: result.detail };
  } catch (err) {
    return { name, ...probeStatus(err) };
  }
}

const KEY_SOURCE_HELP =
  "run alexactl session keygen --out <file> and set ALEXACTL_SESSION_KEY_FILE, or install a Secret Service";

function pathFlavor(platform: NodeJS.Platform): path.PlatformPath {
  return platform === "win32" ? path.win32 : path.posix;
}

function isInside(p: path.PlatformPath, parent: string, child: string): boolean {
  const rel = p.relative(parent, child);
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${p.sep}`) && !p.isAbsolute(rel);
}

function resolvePathsSafe(ctx: DoctorContext): { paths?: Paths; error?: string } {
  try {
    return { paths: ctx.paths ?? resolvePaths({ env: ctx.env, platform: ctx.platform }) };
  } catch (err) {
    return { error: errorMessage(err) };
  }
}

// Names the config files in play and whether each exists; never reads or prints their contents.
function configFilesCheck(ctx: DoctorContext): Check {
  const env = ctx.env ?? process.env;
  const platform = ctx.platform ?? process.platform;
  const { paths, error } = resolvePathsSafe(ctx);
  if (!paths) return { name: "config files", status: CheckStatus.Skipped, detail: error ?? "n/a" };
  const sources = configSources(env, platform, paths.configFile);
  return {
    name: "config files",
    status: CheckStatus.Ok,
    detail: sources
      .map((s) => `${s.layer} ${s.file} (${s.present ? "present" : "absent"})`)
      .join("; "),
  };
}

function environmentChecks(ctx: DoctorContext): Check[] {
  const platform = ctx.platform ?? process.platform;
  const node = ctx.nodeVersion ?? process.versions.node;
  const checks: Check[] = [
    {
      name: "platform",
      status: CheckStatus.Ok,
      detail: `${platform} ${ctx.arch ?? process.arch}, node ${node}`,
    },
  ];
  const { paths, error } = resolvePathsSafe(ctx);
  if (!paths) {
    checks.push({ name: "config dir", status: CheckStatus.Fail, detail: error ?? "invalid" });
    return checks;
  }
  if (platform === "win32") {
    const home = ctx.home ?? os.homedir();
    const outside = !isInside(path.win32, home, paths.configDir);
    checks.push({
      name: "config dir",
      status: outside ? CheckStatus.Warn : CheckStatus.Ok,
      detail:
        `${paths.configDir} (file permissions are not enforced on Windows; the session file is encrypted)` +
        (outside
          ? "; the directory is outside your home directory, so its default permissions may be wider"
          : ""),
    });
  } else {
    checks.push({ name: "config dir", status: CheckStatus.Ok, detail: paths.configDir });
    checks.push(...permissionChecks(ctx, paths));
  }
  return checks;
}

function statMode(target: string): number | null {
  try {
    return fs.statSync(target).mode;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw err;
  }
}

// Modes are applied only when a file or directory is created, so ones that already existed can be
// wider than 0600 and 0700. Report them; nothing is changed.
function permissionChecks(ctx: DoctorContext, paths: Paths): Check[] {
  const mode = ctx.pathMode ?? statMode;
  const targets: Array<[string, string, string]> = [
    [paths.configDir, "700", "directory"],
    [paths.snapshotsDir, "700", "directory"],
    [paths.sessionFile, "600", "file"],
    [paths.auditFile, "600", "file"],
  ];
  const wide: string[] = [];
  let present = 0;
  for (const [target, want, kind] of targets) {
    let bits: number | null;
    try {
      bits = mode(target);
    } catch {
      continue; // unreadable: not worth a failure, doctor must not crash on a stat error
    }
    if (bits === null) continue;
    present++;
    if ((bits & 0o077) !== 0) {
      wide.push(
        `${target} is ${(bits & 0o777).toString(8).padStart(3, "0")}, readable or writable by ` +
          `group or others; run chmod ${want} on this ${kind}`,
      );
    }
  }
  if (present === 0) return [];
  return [
    wide.length > 0
      ? { name: "permissions", status: CheckStatus.Warn, detail: wide.join("; ") }
      : { name: "permissions", status: CheckStatus.Ok, detail: "owner only" },
  ];
}

// File backend only. Never prints key material: names the source, a path, or a warning.
async function keySourceCheck(
  ctx: DoctorContext,
  info: StoreSelectionInfo,
  paths: Paths,
): Promise<Check> {
  const env = ctx.env ?? process.env;
  const platform = ctx.platform ?? process.platform;
  const keys = (ctx.makeKeys ?? (() => chooseKeyProvider(env, paths.configDir)))();
  const probe = await probeWithTimeout(() => keys.probe(), KEY_PROBE_TIMEOUT_MS, "key source");
  if (!probe.available) {
    return {
      name: "key source",
      status: CheckStatus.Fail,
      detail: `${probe.detail}; ${KEY_SOURCE_HELP}`,
    };
  }
  const p = pathFlavor(platform);
  const warnings: string[] = [];
  let label: string;
  if (info.keySource === "env") {
    label = "env (ALEXACTL_SESSION_KEY)";
    const hasKeyringKey =
      ctx.keyringHasKey ??
      (async () => {
        const key = await keyringProvider({
          account: keyringAccountFor(
            env["ALEXACTL_CONFIG_DIR"] ? paths.configDir : undefined,
            platform,
          ),
        }).getKey();
        key?.fill(0);
        return key !== null;
      });
    const shadows = await probeWithTimeout(
      async () => ({ available: await hasKeyringKey(), detail: "" }),
      KEY_PROBE_TIMEOUT_MS,
      "keyring",
    );
    if (shadows.available) warnings.push("env overrides keyring");
  } else if (info.keySource === "keyfile") {
    const file = p.resolve(env["ALEXACTL_SESSION_KEY_FILE"] ?? "");
    label = `key file (${file})`;
    if (isInside(p, paths.configDir, file)) {
      warnings.push(
        "the key file is inside the config dir, so key and ciphertext travel together (plaintext equivalent)",
      );
    }
    if (platform !== "win32") {
      try {
        const mode = (ctx.keyFileMode ?? ((f) => fs.statSync(f).mode))(file);
        if ((mode & 0o077) !== 0) {
          warnings.push("the key file is readable by group or others; run chmod 600 on it");
        }
      } catch {
        // The probe already vouched for the file; a stat race is not worth a failure.
      }
    }
  } else {
    label = `keyring (service ${KEYRING_SERVICE})`;
  }
  return {
    name: "key source",
    status: warnings.length > 0 ? CheckStatus.Warn : CheckStatus.Ok,
    detail: [label, ...warnings].join("; "),
  };
}

async function sessionChecks(ctx: DoctorContext): Promise<Check[]> {
  const { config, store } = ctx;
  if (!store || !config) {
    return [{ name: "session", status: CheckStatus.Skipped, detail: "needs a valid config" }];
  }
  const checks: Check[] = [];
  let where = "the session store";
  if (isLazySessionStore(store)) {
    let info: StoreSelectionInfo;
    try {
      info = await store.describe();
    } catch (err) {
      // A selection error (no usable backend) is a failed check, never a crash.
      return [{ name: "secret backend", status: CheckStatus.Fail, detail: errorMessage(err) }];
    }
    where = info.backend === "pass" ? `pass entry ${info.location}` : info.location;
    checks.push({
      name: "secret backend",
      // Legacy pass is a deliberate, working choice, not a defect, and there is no info status.
      status: CheckStatus.Ok,
      detail:
        info.backend === "pass"
          ? info.legacy
            ? `pass, entry ${info.location} (legacy, existing entry kept; run "alexactl session migrate" to use the encrypted file store)`
            : `pass, entry ${info.location} (${info.reason})`
          : `file, ${info.location}`,
    });
    if (info.backend === "file") {
      const { paths } = resolvePathsSafe(ctx);
      if (paths) checks.push(await keySourceCheck(ctx, info, paths));
    }
  }
  let session;
  try {
    // A locked or broken GPG agent makes `pass show` wait forever; report that as a failed check.
    session = await withTimeout(
      store.load(),
      ctx.loadTimeoutMs ?? SESSION_LOAD_TIMEOUT_MS,
      `reading the session from ${where}`,
    );
  } catch (err) {
    // Includes a missing pass binary, an unreadable entry and an undecryptable session.enc.
    checks.push({ name: "session present", status: CheckStatus.Fail, detail: errorMessage(err) });
    return checks;
  }
  if (!session) {
    checks.push({
      name: "session present",
      status: CheckStatus.Fail,
      detail: `no session in ${where}; run "alexactl login"`,
    });
    return checks;
  }
  checks.push({ name: "session present", status: CheckStatus.Ok, detail: where });

  const captured = session.capturedAt ? Date.parse(session.capturedAt) : NaN;
  if (Number.isNaN(captured)) {
    checks.push({
      name: "session age",
      status: CheckStatus.Warn,
      detail: "capture time unknown",
    });
  } else {
    const days = Math.floor(((ctx.now?.() ?? new Date()).getTime() - captured) / 86_400_000);
    checks.push({
      name: "session age",
      status: CheckStatus.Ok,
      detail: `captured ${session.capturedAt} (${days} day(s) ago); age alone does not mean it expired`,
    });
  }

  if (!session.region) {
    checks.push({
      name: "session region",
      status: CheckStatus.Warn,
      detail: `no region recorded; assuming ${config.region}. Run "alexactl login" to record it`,
    });
  } else if (session.region !== config.region) {
    checks.push({
      name: "session region",
      status: CheckStatus.Fail,
      detail: `session is for ${session.region} but the active region is ${config.region}`,
    });
  } else {
    checks.push({ name: "session region", status: CheckStatus.Ok, detail: session.region });
  }
  return checks;
}

// Local self check of the linked client library: no network, no request. Shown only with
// --online (plan T4.2). A missing verdict file is "none recorded"; an unreadable one only warns.
function libraryCheck(ctx: DoctorContext): Check {
  const name = "library";
  if (!ctx.online) {
    return {
      name,
      status: CheckStatus.Skipped,
      detail: "pass --online to run the library self check",
    };
  }
  const info = librarySelfCheck();
  const base =
    `spec ${info.specVersion}, ${info.operationCount} operations ` +
    `(${info.restOperations} REST, ${info.graphqlOperations} GraphQL)`;
  const { paths, error } = resolvePathsSafe(ctx);
  if (!paths) {
    return {
      name,
      status: CheckStatus.Warn,
      detail: `${base}, identity verdict unknown: ${error ?? "no config dir"}`,
    };
  }
  try {
    return {
      name,
      status: CheckStatus.Ok,
      detail: `${base}, identity verdict: ${summarizeVerdicts(paths)}`,
    };
  } catch (err) {
    return {
      name,
      status: CheckStatus.Warn,
      detail: `${base}, identity verdict file unreadable: ${errorMessage(err)}`,
    };
  }
}

async function onlineChecks(ctx: DoctorContext): Promise<Check[]> {
  if (!ctx.online) {
    return ["inventory", "groups", "routines"].map((name) => ({
      name: `online: ${name}`,
      status: CheckStatus.Skipped,
      detail: "pass --online to run read-only probes against Amazon",
    }));
  }
  if (!ctx.gateway) {
    const failure = ctx.connectError
      ? probeStatus(ctx.connectError)
      : { status: CheckStatus.Skipped, detail: "needs a valid config and session" };
    return [{ name: "online: connect", ...failure }];
  }
  const gateway = ctx.gateway;
  // The integrity line reuses the two reads below; it adds no request of its own.
  let devicesRead: Device[] | undefined;
  let groupsRead: Group[] | undefined;
  const checks = [
    await probe("online: inventory (getDevices + getSmarthomeDevicesV2)", async () => {
      const devices = await gateway.listDevices();
      devicesRead = devices;
      const smart = devices.filter((d) => d.kind === "smarthome");
      const unknown = smart.filter((d) => d.reachability === "unknown").length;
      return {
        detail: `${devices.length - smart.length} echo, ${smart.length} smart home (${unknown} with unknown reachability)`,
      };
    }),
    await probe("online: groups (listDeviceGroups)", async () => {
      const groups = await gateway.listGroups();
      groupsRead = groups;
      if (groups.some((g) => g.source === GroupSource.PhoenixLegacy)) {
        return {
          status: CheckStatus.Warn,
          detail: `${groups.length} group(s), but the GraphQL read failed and the legacy phoenix route answered`,
        };
      }
      return { detail: `${groups.length} group(s)` };
    }),
    await probe("online: routines (getAutomationRoutines)", async () => ({
      detail: `${(await gateway.listRoutines()).length} routine(s)`,
    })),
  ];
  if (devicesRead && groupsRead) {
    const { summary } = checkGroups(groupsRead, devicesRead);
    checks.splice(2, 0, {
      name: "online: group integrity",
      status: summary.clean ? CheckStatus.Ok : CheckStatus.Warn,
      detail: summary.clean
        ? "no dangling, duplicate or unresolved group members"
        : `${summary.danglingMembers} dangling, ${summary.duplicateMembers} duplicate, ${summary.unresolvedMembers} unresolved, ${summary.emptyGroups} empty group(s); run "alexactl groups check"`,
    });
  } else {
    checks.splice(2, 0, {
      name: "online: group integrity",
      status: CheckStatus.Skipped,
      detail: "needs the inventory and groups probes to succeed",
    });
  }
  return checks;
}

// Read-only diagnostics. Offline checks use local state only; the online probes run only when the
// caller passed --online, call read operations only, and validate the responses against the zod
// wire schemas (a mismatch is reported as "drift").
export async function runDoctor(ctx: DoctorContext): Promise<DoctorReport> {
  const checks: Check[] = [];
  checks.push(
    ctx.config
      ? { name: "config", status: CheckStatus.Ok, detail: `region ${ctx.config.region}` }
      : { name: "config", status: CheckStatus.Fail, detail: ctx.configError ?? "invalid" },
  );
  if (ctx.config) {
    checks.push({
      name: "user agent",
      status: CheckStatus.Ok,
      detail: `API postfix "${ctx.config.apiUserAgentPostfix}", login "${ctx.config.userAgent}"`,
    });
  }
  checks.push(configFilesCheck(ctx));
  checks.push(...environmentChecks(ctx));
  const node = ctx.nodeVersion ?? process.versions.node;
  checks.push({
    name: "node version",
    status: nodeVersionOk(node) ? CheckStatus.Ok : CheckStatus.Fail,
    detail: `${node} (requires >=${MIN_NODE.join(".")})`,
  });
  checks.push({
    name: "experimental commands",
    status: CheckStatus.Warn,
    detail:
      `${EXPERIMENTAL_COMMANDS.join(", ")} (operations: ${experimentalOperations().join(", ")}) ` +
      "use request shapes never run against a live account",
  });
  checks.push(...(await sessionChecks(ctx)));
  checks.push(libraryCheck(ctx));
  checks.push(...(await onlineChecks(ctx)));

  const report: DoctorReport = {
    online: ctx.online,
    checks,
    ok: checks.every((c) => PASSING.has(c.status)),
  };
  ctx.render.print(report, (data, line) => {
    for (const c of data.checks) line(`[${c.status}] ${c.name}: ${c.detail}`);
    line(data.ok ? "No problems found." : "Problems found.");
  });
  return report;
}
