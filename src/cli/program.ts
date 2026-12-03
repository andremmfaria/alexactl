import { Command, Option } from "commander";
import { createGateway } from "../gateway/createGateway.js";
import { RemoteLibAdapter } from "../gateway/adapters/remoteLib.js";
import { createLazySessionStore, type LazySessionStore } from "../session/lazySessionStore.js";
import { selectSessionStore } from "../session/selectStore.js";
import type { SessionStore } from "../session/sessionStore.js";
import { loadConfig, type Config } from "../utils/config.js";
import { AlexaError, UsageError, errorMessage } from "../utils/errors.js";
import { createLogger, type Logger } from "../utils/logging.js";
import { resolvePaths, type Paths } from "../utils/paths.js";
import {
  EXPERIMENTAL_COMMANDS,
  VERSION,
  type AlexaGateway,
  type GroupMemberOperation,
  type LogLevel,
  type WriteFlags,
} from "../utils/types.js";
import { compileFilter } from "../domain/filter.js";
import * as devicesCmd from "./commands/devices.js";
import * as doctor from "./commands/doctor.js";
import * as groups from "./commands/groups.js";
import * as inventory from "./commands/inventory.js";
import * as loginCmd from "./commands/login.js";
import * as routines from "./commands/routines.js";
import * as sessionCmd from "./commands/session.js";
import * as settings from "./commands/settings.js";
import { createRenderer, terminalOptions, type CommandContext, type Renderer } from "./render.js";

// Everything the program needs from the outside world, injected so tests can run it in-process.
export interface ProgramDeps {
  loadConfig(overrides: Record<string, unknown>): Promise<Config>;
  createLogger(level: LogLevel): Logger;
  createSessionStore(config: Config): SessionStore;
  createGateway(
    config: Config,
    flags: WriteFlags,
    logger: Logger,
    options: { persistSession: boolean },
  ): Promise<AlexaGateway>;
  // Waits for background session saves and throws if any failed, so a lost refresh is never silent.
  flushSession(): Promise<void>;
  write: (text: string) => void;
  // Warnings and notices (stderr), kept off stdout so --json output stays parseable.
  writeErr?(text: string): void;
  setExitCode(code: number): void;
  // Local session commands only. Default to the real paths and the real pass, keyring and files.
  paths?: Paths;
  sessionDeps?: sessionCmd.SessionCommandDeps;
}

export function defaultDeps(): ProgramDeps {
  let adapter: RemoteLibAdapter | undefined;
  // One lazy store per process: doctor, login and the gateway all see the same backend, and the
  // selection (which may probe pass or the keyring) runs once, on first use.
  let sessionStore: LazySessionStore | undefined;
  // An invalid ALEXACTL_CONFIG_DIR must not stop --version or doctor: doctor reports it as a failed
  // check, and every command that needs the paths gets the same error when it asks for them.
  let resolved: Paths | undefined;
  try {
    resolved = resolvePaths();
  } catch {
    resolved = undefined;
  }
  const requirePaths = (): Paths => resolved ?? resolvePaths();
  const lazyStore = (config: Config): LazySessionStore =>
    (sessionStore ??= createLazySessionStore(() => selectSessionStore(config, requirePaths())));
  return {
    loadConfig: (overrides) => loadConfig({ overrides }),
    createLogger: (level) => createLogger({ level }),
    createSessionStore: (config) => lazyStore(config),
    async createGateway(config, flags, logger, options) {
      const paths = requirePaths();
      const connected = await RemoteLibAdapter.connect(
        config,
        lazyStore(config),
        logger,
        undefined,
        options,
      );
      adapter = connected;
      return createGateway(config, {
        adapter: connected,
        plan: connected.plan,
        logger,
        flags,
        snapshotDir: paths.snapshotsDir,
        auditFile: paths.auditFile,
        onAuditError: (message) => void process.stderr.write(`alexactl: ${message}\n`),
        // stderr keeps --json output on stdout parseable.
        onSnapshot: (file) => void process.stderr.write(`alexactl: snapshot written to ${file}\n`),
      });
    },
    async flushSession() {
      const failures = (await adapter?.flushSessionSaves()) ?? [];
      if (failures.length > 0) {
        throw new AlexaError(`Failed to persist the refreshed session: ${failures.join("; ")}`, {
          hint: 'The stored session may be stale. Run "alexactl login check", and "alexactl login" if it fails.',
        });
      }
    },
    write: (text) => void process.stdout.write(text),
    writeErr: (text) => void process.stderr.write(text),
    setExitCode: (code) => {
      process.exitCode = code;
    },
    ...(resolved ? { paths: resolved } : {}),
  };
}

interface GlobalOptions {
  json?: boolean;
  wide?: boolean;
  region?: string;
  verbose?: number;
}

// Write flags plus whatever command specific options commander parsed.
type CommandFlags = WriteFlags & Record<string, unknown>;

function addWriteFlags(cmd: Command): Command {
  return cmd
    .option("--dry-run", "print what would change without applying it")
    .option("--yes", "apply the change (required for any write, and for all destructive ops)");
}

// Destructive deletes need --confirm <id> as well as --yes.
function addDeleteFlags(cmd: Command): Command {
  return addWriteFlags(cmd).option(
    "--confirm <id>",
    "type the exact id of the target to confirm a delete (also needs --yes)",
  );
}

function commandPath(cmd: Command): string {
  const names: string[] = [];
  for (let c: Command | null = cmd; c?.parent; c = c.parent) names.unshift(c.name());
  return names.join(" ");
}

const csv = (value: string) => value.split(",");

const filterOf = (flags: CommandFlags): string | undefined =>
  typeof flags["filter"] === "string" ? flags["filter"] : undefined;

function addFilterOption(cmd: Command): Command {
  return cmd.option(
    "--filter <expression>",
    "keep only matching rows: field:value, field:{regex}, | for OR, & for AND (see docs/project/reference/ops/usage.md)",
  );
}

function routineOptions(flags: CommandFlags): routines.RoutineFileOptions {
  return {
    routine: typeof flags["routine"] === "string" ? flags["routine"] : undefined,
    allowSensitive: Boolean(flags["allowSensitive"]),
    allowDuplicate: Boolean(flags["allowDuplicate"]),
  };
}

export function buildProgram(deps: ProgramDeps): Command {
  const program = new Command();
  program.name("alexactl").description("Unofficial Amazon Alexa account CLI").version(VERSION);
  program.option("--json", "machine-readable JSON output", false);
  program.option("--wide", "do not truncate table columns to the terminal width", false);
  program.option("--region <region>", "Amazon region (amazon.co.uk, amazon.ie, amazon.com)");
  program.option(
    "-v, --verbose",
    "log to stderr (-v info, -vv debug)",
    (_v, prev: number) => prev + 1,
    0,
  );

  const global = () => program.opts<GlobalOptions>();
  const renderer = (): Renderer =>
    createRenderer({
      json: Boolean(global().json),
      write: deps.write,
      wide: Boolean(global().wide),
      ...terminalOptions(),
    });

  async function setup() {
    const config = await deps.loadConfig({ region: global().region });
    const verbose = global().verbose ?? 0;
    const level: LogLevel = verbose >= 2 ? "debug" : verbose === 1 ? "info" : config.logLevel;
    return { config, logger: deps.createLogger(level) };
  }

  // Wires a command that talks to the gateway. Errors propagate to the top-level handler.
  function gatewayHandler<Args extends string[]>(
    cmd: Command,
    run: (ctx: CommandContext, args: Args, flags: CommandFlags) => Promise<unknown>,
  ): (...actionArgs: unknown[]) => Promise<void> {
    return async (...actionArgs: unknown[]) => {
      const flags = actionArgs[actionArgs.length - 2] as CommandFlags;
      const args = actionArgs.slice(0, -2) as Args;
      // A bad --filter is a usage error before any connection to Amazon is made.
      if (typeof flags["filter"] === "string") compileFilter(flags["filter"]);
      const { config, logger } = await setup();
      const name = commandPath(cmd);
      if ((EXPERIMENTAL_COMMANDS as readonly string[]).includes(name)) {
        deps.writeErr?.(
          `alexactl: EXPERIMENTAL: "${name}" uses Amazon request shapes taken from other projects and never run against a live account; verify the result with a list command.\n`,
        );
      }
      // A dry run, or a write command without --yes (an implicit dry run), must leave the stored
      // session untouched. Read-only commands may persist a refreshed cookie.
      const isWrite = cmd.options.some((o) => o.long === "--yes");
      const persistSession = !flags.dryRun && (!isWrite || Boolean(flags.yes));
      const gateway = await deps.createGateway(
        config,
        {
          yes: flags.yes,
          dryRun: flags.dryRun,
          confirm: typeof flags["confirm"] === "string" ? flags["confirm"] : undefined,
        },
        logger,
        { persistSession },
      );
      try {
        await run({ gateway, render: renderer() }, args, flags);
      } catch (err) {
        await deps.flushSession().catch(() => undefined); // never mask the command's own error
        throw err;
      }
      await deps.flushSession();
    };
  }

  function gatewayAction<Args extends string[]>(
    cmd: Command,
    run: (ctx: CommandContext, args: Args, flags: CommandFlags) => Promise<unknown>,
  ): Command {
    return cmd.action(gatewayHandler(cmd, run));
  }

  // login (no gateway: no session exists before it)
  const login = program
    .command("login")
    .description("Capture an Alexa session via the local login proxy (manual browser sign-in only)")
    .option("--lan", "listen on one LAN address instead of loopback (plain HTTP, see docs)")
    .option("--session-file <path>", "import a session exported elsewhere from a private file")
    .option("--session-stdin", "import a session exported elsewhere from stdin (hidden prompt)");
  login.action(async (options: { lan?: boolean; sessionFile?: string; sessionStdin?: boolean }) => {
    const { config } = await setup();
    const store = deps.createSessionStore(config);
    if (options.sessionFile !== undefined || options.sessionStdin) {
      if (options.lan || (options.sessionFile !== undefined && options.sessionStdin)) {
        throw new UsageError("Use only one of --lan, --session-file and --session-stdin.");
      }
      const source =
        options.sessionFile !== undefined
          ? { file: options.sessionFile }
          : { stdin: true as const };
      await loginCmd.loginWithSession({ config, store, render: renderer() }, source);
      return;
    }
    await loginCmd.login({ config, store, render: renderer(), lan: Boolean(options.lan) });
  });
  login
    .command("check")
    .description("Report whether a session is stored, without reading its contents")
    .action(async () => {
      const { config } = await setup();
      const render = renderer();
      const result = await loginCmd.loginCheck({ store: deps.createSessionStore(config), render });
      if (!result.present && !render.json) deps.setExitCode(1);
    });

  // session: local commands, never the gateway (nothing here talks to Amazon).
  const session = program
    .command("session")
    .description("Local session storage commands (no Amazon calls)");
  session
    .command("migrate")
    .description(
      "Copy the session from the pass entry to the encrypted file store (dry run unless --yes)",
    )
    .option("--yes", "apply the migration")
    .option("--overwrite", "replace an existing session.enc")
    .option("--remove-source", "afterwards remove the pass entry (needs --confirm <entry>)")
    .option("--confirm <entry>", "the exact pass entry name, required with --remove-source")
    .action(
      async (options: {
        yes?: boolean;
        overwrite?: boolean;
        removeSource?: boolean;
        confirm?: string;
      }) => {
        const { config } = await setup();
        await sessionCmd.migrateSession(
          {
            config,
            paths: deps.paths ?? resolvePaths(),
            render: renderer(),
            writeErr: (text) => deps.writeErr?.(text),
          },
          options,
          deps.sessionDeps,
        );
      },
    );

  session
    .command("export")
    .description(
      'Print the stored session as JSON for "login --session-file" elsewhere (a credential; dry run unless --yes)',
    )
    .option("--yes", "print the session on stdout")
    .action(async (options: { yes?: boolean }) => {
      const { config } = await setup();
      await sessionCmd.exportSession(
        {
          store: deps.createSessionStore(config),
          render: renderer(),
          write: deps.write,
          writeErr: (text) => deps.writeErr?.(text),
        },
        options,
      );
    });

  session
    .command("keygen")
    .description("Create a random session key file for headless hosts (never prints the key)")
    .requiredOption("--out <file>", "where to write the key (0600, refuses to overwrite)")
    .action(async (options: { out: string }) => {
      const { config } = await setup();
      sessionCmd.keygen(
        {
          config,
          paths: deps.paths ?? resolvePaths(),
          render: renderer(),
          writeErr: (text) => deps.writeErr?.(text),
        },
        options.out,
      );
    });

  // doctor (no gateway unless --online: it must work with a missing or broken session)
  program
    .command("doctor")
    .description("Check config, session and runtime; --online adds read-only probes of Amazon")
    .option("--online", "also run read-only probes against Amazon (off by default)")
    .action(async (options: { online?: boolean }) => {
      const online = Boolean(options.online);
      let config: Config | undefined;
      let configError: string | undefined;
      try {
        config = await deps.loadConfig({ region: global().region });
      } catch (err) {
        configError = errorMessage(err);
      }
      const verbose = global().verbose ?? 0;
      const level: LogLevel =
        verbose >= 2 ? "debug" : verbose === 1 ? "info" : (config?.logLevel ?? "warn");
      let gateway: AlexaGateway | undefined;
      let connectError: unknown;
      if (online && config) {
        try {
          gateway = await deps.createGateway(config, {}, deps.createLogger(level), {
            persistSession: true,
          });
        } catch (err) {
          connectError = err;
        }
      }
      const report = await doctor.runDoctor({
        config,
        configError,
        store: config ? deps.createSessionStore(config) : undefined,
        render: renderer(),
        gateway,
        connectError,
        online,
      });
      if (online) await deps.flushSession().catch(() => undefined);
      if (!report.ok) deps.setExitCode(1);
    });

  // inventory: the overview (devices and groups)
  const inv = program
    .command("inventory")
    .description("Overview of Echo devices, smart home devices, and groups");
  gatewayAction(addFilterOption(inv), (ctx, _args, flags) =>
    inventory.listInventory(ctx, filterOf(flags)),
  );
  gatewayAction(
    inv
      .command("stale")
      .description("Report duplicate and possibly stale smart home devices (read-only)"),
    (ctx) => inventory.staleReport(ctx),
  );

  // devices: one noun for listing, showing, renaming and deleting a device. "devices <id|name>"
  // is shorthand for "devices show <id|name>".
  const dev = program
    .command("devices")
    .description("List, show, rename and delete devices (devices <id|name> shows one)")
    .argument("[idOrName]", "shorthand for: devices show <id|name>");
  const showShorthand = gatewayHandler(dev, (ctx, [idOrName]) =>
    devicesCmd.showDevice(ctx, idOrName),
  );
  dev.action(async (...actionArgs: unknown[]) => {
    if (actionArgs[0] === undefined) {
      throw new UsageError(
        "Missing device. Use: devices list | show <id|name> | rename <device> <newName> | delete <device> (or devices <id|name>); see alexactl devices --help.",
      );
    }
    await showShorthand(...actionArgs);
  });
  gatewayAction(
    addFilterOption(dev.command("list").description("List Echo and smart home devices")),
    (ctx, _args, flags) => devicesCmd.listDevices(ctx, filterOf(flags)),
  );
  gatewayAction(
    dev
      .command("show <idOrName>")
      .description("Show the full record of one device and its groups (read-only)"),
    (ctx, [idOrName]) => devicesCmd.showDevice(ctx, idOrName),
  );
  gatewayAction(
    addWriteFlags(dev.command("rename <device> <newName>").description("Rename an Echo device")),
    (ctx, [device, newName]) => devicesCmd.renameDevice(ctx, device, newName),
  );
  gatewayAction(
    addDeleteFlags(
      dev
        .command("delete <device>")
        .description(
          "Delete a device by id or name that matches exactly one device: smart home devices are forgotten, Echo and app devices are deregistered (destructive, EXPERIMENTAL)",
        ),
    ),
    (ctx, [device]) => devicesCmd.deleteDevice(ctx, device),
  );

  // groups
  const grp = program.command("groups").description("Manage smart home groups");
  gatewayAction(addFilterOption(grp.command("list")), (ctx, _args, flags) =>
    groups.listGroups(ctx, filterOf(flags)),
  );
  gatewayAction(
    addFilterOption(
      grp
        .command("check")
        .description(
          "Scan groups for dangling, duplicate and unresolved members (read-only; exit 1 when findings exist)",
        )
        .option("--probe", "explain each dangling member with a read-only lookup, when one exists"),
    ),
    async (ctx, _args, flags) => {
      const result = await groups.checkGroupIntegrity(ctx, {
        probe: Boolean(flags["probe"]),
        filter: filterOf(flags),
      });
      if (!result.summary.clean) deps.setExitCode(1);
    },
  );
  gatewayAction(
    addWriteFlags(
      grp
        .command("create <name> <deviceIds>")
        .description(
          "Create a group (EXPERIMENTAL). deviceIds are comma-separated endpoint ids from inventory",
        ),
    ),
    (ctx, [name, deviceIds]) => groups.createGroup(ctx, name, csv(deviceIds)),
  );
  gatewayAction(
    addWriteFlags(
      grp
        .command("set-members <groupId> <deviceIds>")
        .description(
          "Add (default) or remove group members, one id per call (EXPERIMENTAL). deviceIds are comma-separated endpoint ids",
        )
        .addOption(
          new Option("--operation <op>", "add, remove or replace (replace only when asked)")
            .choices(["add", "remove", "replace"])
            .default("add"),
        )
        .option(
          "--allow-removal",
          "let replace drop current members (Echo members included); otherwise refused",
        ),
    ),
    (ctx, [groupId, deviceIds], flags) =>
      groups.setGroupMembers(ctx, groupId, csv(deviceIds), {
        operation: String(flags["operation"]).toUpperCase() as GroupMemberOperation,
        allowRemoval: Boolean(flags["allowRemoval"]),
      }),
  );
  gatewayAction(
    addDeleteFlags(
      grp.command("delete <groupId>").description("Delete a group (destructive, EXPERIMENTAL)"),
    ),
    (ctx, [groupId]) => groups.deleteGroup(ctx, groupId),
  );

  // routines
  const rtn = program.command("routines").description("Manage Alexa automation routines");
  gatewayAction(addFilterOption(rtn.command("list")), (ctx, _args, flags) =>
    routines.listRoutines(ctx, filterOf(flags)),
  );
  gatewayAction(
    addWriteFlags(
      rtn
        .command("export <filePath>")
        .description("Export all routines to an alexactl routines JSON file"),
    ),
    (ctx, [filePath], flags) => routines.exportRoutines(ctx, filePath, flags),
  );
  gatewayAction(
    addWriteFlags(
      rtn
        .command("import <filePath>")
        .description(
          "Create a routine (DISABLED) from an alexactl routines export file (EXPERIMENTAL)",
        )
        .option("--routine <nameOrId>", "which routine of the file to import")
        .option("--allow-sensitive", "allow actions on locks, doors or security")
        .option("--allow-duplicate", "allow a name that already exists"),
    ),
    (ctx, [filePath], flags) => routines.importRoutine(ctx, filePath, routineOptions(flags)),
  );
  gatewayAction(
    addWriteFlags(
      rtn
        .command("edit <routineId> <filePath>")
        .description("Replace a routine from an alexactl routines export file (EXPERIMENTAL)")
        .option("--routine <nameOrId>", "which routine of the file to use")
        .option("--allow-sensitive", "allow actions on locks, doors or security"),
    ),
    (ctx, [routineId, filePath], flags) =>
      routines.editRoutine(ctx, routineId, filePath, routineOptions(flags)),
  );
  gatewayAction(
    addDeleteFlags(
      rtn.command("delete <routineId>").description("Delete a routine (destructive, EXPERIMENTAL)"),
    ),
    (ctx, [routineId]) => routines.deleteRoutine(ctx, routineId),
  );
  gatewayAction(
    addWriteFlags(
      rtn
        .command("trigger <routineIdOrName> <deviceSerialOrName>")
        .description("Trigger a routine as if spoken to the given device"),
    ),
    (ctx, [routine, device]) => routines.triggerRoutine(ctx, routine, device),
  );

  // settings
  const set = program
    .command("settings")
    .description("Device settings: volume, DND, speak/announce, alarms, timers");
  gatewayAction(
    addWriteFlags(
      set.command("volume <deviceSerialOrName> <level>").description("Set device volume (0-100)"),
    ),
    (ctx, [device, level]) => settings.setVolume(ctx, device, Number(level)),
  );
  gatewayAction(
    addWriteFlags(
      set.command("dnd <deviceSerialOrName> <onOrOff>").description("Set Do Not Disturb (on|off)"),
    ),
    (ctx, [device, onOrOff]) => settings.setDoNotDisturb(ctx, device, onOrOff === "on"),
  );
  gatewayAction(
    addWriteFlags(
      set.command("speak <deviceSerialOrName> <text>").description("Make the device speak text"),
    ),
    (ctx, [device, text]) => settings.speak(ctx, device, text),
  );
  gatewayAction(
    addWriteFlags(
      set
        .command("announce <deviceSerialOrName> <text>")
        .description("Send a household announcement from this device"),
    ),
    (ctx, [device, text]) => settings.announce(ctx, device, text),
  );
  const alarms = set
    .command("alarms-timers")
    .description("List/create/delete alarms, timers, and reminders");
  gatewayAction(alarms.command("list"), (ctx) => settings.listAlarmsAndTimers(ctx));
  gatewayAction(
    addWriteFlags(
      alarms
        .command("create <deviceSerialOrName> <type> <label> <epochMillis>")
        .description("Create an Alarm, Timer, or Reminder. type is Alarm|Timer|Reminder"),
    ),
    (ctx, [device, type, label, epochMillis]) =>
      settings.createAlarmOrTimer(ctx, device, type, label, Number(epochMillis)),
  );
  gatewayAction(
    addDeleteFlags(
      alarms
        .command("delete <notificationId>")
        .description("Delete an Alarm, Timer, or Reminder (destructive)"),
    ),
    (ctx, [notificationId]) => settings.deleteAlarmOrTimer(ctx, notificationId),
  );

  return program;
}
