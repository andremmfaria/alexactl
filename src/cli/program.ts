import path from "node:path";
import { Command, Option } from "commander";
import { createGateway } from "../gateway/createGateway.js";
import { RemoteLibAdapter } from "../gateway/adapters/remoteLib.js";
import { createSessionStore, type SessionStore } from "../session/sessionStore.js";
import { configDir, loadConfig, type Config } from "../utils/config.js";
import { AlexaError, errorMessage } from "../utils/errors.js";
import { createLogger, type Logger } from "../utils/logging.js";
import {
  EXPERIMENTAL_COMMANDS,
  VERSION,
  type AlexaGateway,
  type GroupMemberOperation,
  type LogLevel,
  type WriteFlags,
} from "../utils/types.js";
import * as doctor from "./commands/doctor.js";
import * as groups from "./commands/groups.js";
import * as inventory from "./commands/inventory.js";
import * as loginCmd from "./commands/login.js";
import * as routines from "./commands/routines.js";
import * as settings from "./commands/settings.js";
import { createRenderer, type CommandContext, type Renderer } from "./render.js";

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
  write(text: string): void;
  // Warnings and notices (stderr), kept off stdout so --json output stays parseable.
  writeErr?(text: string): void;
  setExitCode(code: number): void;
}

export function defaultDeps(): ProgramDeps {
  let adapter: RemoteLibAdapter | undefined;
  return {
    loadConfig: (overrides) => loadConfig({ overrides }),
    createLogger: (level) => createLogger({ level }),
    createSessionStore: (config) => createSessionStore(config.passEntryName),
    async createGateway(config, flags, logger, options) {
      const connected = await RemoteLibAdapter.connect(
        config,
        createSessionStore(config.passEntryName),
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
        snapshotDir: path.join(configDir(), "snapshots"),
        auditFile: path.join(configDir(), "audit.jsonl"),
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
  };
}

interface GlobalOptions {
  json?: boolean;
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
  program.option("--region <region>", "Amazon region (amazon.co.uk, amazon.ie, amazon.com)");
  program.option(
    "-v, --verbose",
    "log to stderr (-v info, -vv debug)",
    (_v, prev: number) => prev + 1,
    0,
  );

  const global = () => program.opts<GlobalOptions>();
  const renderer = (): Renderer =>
    createRenderer({ json: Boolean(global().json), write: deps.write });

  async function setup() {
    const config = await deps.loadConfig({ region: global().region });
    const verbose = global().verbose ?? 0;
    const level: LogLevel = verbose >= 2 ? "debug" : verbose === 1 ? "info" : config.logLevel;
    return { config, logger: deps.createLogger(level) };
  }

  // Wires a command that talks to the gateway. Errors propagate to the top-level handler.
  function gatewayAction<Args extends string[]>(
    cmd: Command,
    run: (ctx: CommandContext, args: Args, flags: CommandFlags) => Promise<unknown>,
  ): Command {
    return cmd.action(async (...actionArgs: unknown[]) => {
      const flags = actionArgs[actionArgs.length - 2] as CommandFlags;
      const args = actionArgs.slice(0, -2) as Args;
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
    });
  }

  // login (no gateway: no session exists before it)
  const login = program
    .command("login")
    .description(
      "Capture an Alexa session via the local login proxy (manual browser sign-in only)",
    );
  login.action(async () => {
    const { config } = await setup();
    await loginCmd.login({ config, store: deps.createSessionStore(config), render: renderer() });
  });
  login
    .command("check")
    .description("Report whether a session is stored, without reading its contents")
