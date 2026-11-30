import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { FileSecretStore } from "../../session/fileSecretStore.js";
import {
  ENV_KEY_FILE_VAR,
  SESSION_KEY_BYTES,
  chooseKeyProvider,
  type KeyProvider,
} from "../../session/keyProvider.js";
import { validateCompleteSession } from "../../session/sessionImport.js";
import type { SessionStore } from "../../session/sessionStore.js";
import { passClient, passRemover, type PassClient, type PassRemover } from "../../session/pass.js";
import type { AtomicFsDeps } from "../../utils/atomicFs.js";
import type { Config } from "../../utils/config.js";
import {
  AuthExpiredError,
  ConfigError,
  UsageError,
  VerificationFailedError,
} from "../../utils/errors.js";
import { ensurePrivateDir, writePrivateFile } from "../../utils/privateFs.js";
import type { Paths } from "../../utils/paths.js";
import type { Renderer } from "../render.js";

// Local session commands. They never touch Amazon: no gateway, no OPERATIONS entry. Destructive
// ones are guarded by their own --yes (and --confirm), because an agent may be handed --yes.

export interface SessionCommandDeps {
  pass?: PassClient;
  remover?: PassRemover;
  makeKeys?: () => KeyProvider;
  fileExists?: (file: string) => boolean;
  atomic?: AtomicFsDeps;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
}

export interface SessionCommandContext {
  config: Config;
  paths: Paths;
  render: Renderer;
  // Notices (stderr), kept off stdout so --json output stays parseable.
  writeErr: (text: string) => void;
}

export interface MigrateOptions {
  yes?: boolean;
  overwrite?: boolean;
  removeSource?: boolean;
  confirm?: string;
}

export interface MigrateResult {
  applied: boolean;
  from: string;
  to: string;
  removedSource: boolean;
}

// Copies the pass session into the encrypted file store. Dry run by default. Order: key first (so
// a keyring failure aborts before any write), read pass, write file, read back and compare by
// parsed equality, and only then, if asked, remove the pass entry.
export async function migrateSession(
  ctx: SessionCommandContext,
  opts: MigrateOptions,
  deps: SessionCommandDeps = {},
): Promise<MigrateResult> {
  const { config, paths, render, writeErr } = ctx;
  const env = deps.env ?? process.env;
  if ((deps.platform ?? process.platform) === "win32") {
    throw new ConfigError("There is no pass session to migrate on Windows.");
  }
  const entry = config.passEntryName;
  if (opts.removeSource && opts.confirm !== entry) {
    throw new UsageError(
      `--remove-source needs --confirm ${entry} (the exact pass entry name), even with --yes.`,
    );
  }
  if ((deps.fileExists ?? existsSync)(paths.sessionFile) && !opts.overwrite) {
    throw new ConfigError(
      `${paths.sessionFile} already exists; migrate would replace it. Pass --overwrite to replace it.`,
    );
  }
  const result: MigrateResult = {
    applied: false,
    from: `pass entry ${entry}`,
    to: paths.sessionFile,
    removedSource: false,
  };
  if (!opts.yes) {
    render.print(result, (data, line) => {
      line(`Dry run: would copy the session from ${data.from} to ${data.to}.`);
      line("It would verify the copy by reading it back and comparing it with the original.");
      line(
        opts.removeSource
          ? `Afterwards it would remove the pass entry ${entry} (pass rm -f; pass git history may keep a copy).`
          : "The pass entry would be kept.",
      );
      line("Nothing was changed. Add --yes to apply.");
    });
    return result;
  }

  const keys = (deps.makeKeys ?? (() => chooseKeyProvider(env, paths.configDir)))();
  const key = await keys.getOrCreateKey();
  key.fill(0);

  const raw = await (deps.pass ?? passClient).passShow(entry);
  if (raw === null || raw.trim() === "") {
    throw new ConfigError(`There is no pass entry named "${entry}" to migrate.`);
  }
  let original: unknown;
  try {
    original = JSON.parse(raw);
  } catch {
    throw new AuthExpiredError(
      `The pass entry "${entry}" is not valid JSON; nothing was migrated. Run alexactl login to recapture it.`,
    );
  }

  const file = new FileSecretStore(paths.sessionFile, keys, deps.atomic);
  await file.set(JSON.stringify(original));
  const copied = await file.get();
  const matches = (): boolean => {
    try {
      return copied !== null && isDeepStrictEqual(JSON.parse(copied), original);
    } catch {
      return false;
    }
  };
  if (!matches()) {
    throw new VerificationFailedError(
      "session migrate",
      "the copy to equal the pass entry",
      "a different session; the pass entry was not removed",
    );
  }
  writeErr(`alexactl: copied pass entry ${entry} to ${paths.sessionFile} and verified it\n`);

  if (opts.removeSource) {
    await (deps.remover ?? passRemover).passRemove(entry);
    result.removedSource = true;
    writeErr(`alexactl: removed pass entry ${entry}\n`);
  }
  result.applied = true;
  render.print(result, (data, line) => {
    line(`Migrated ${data.from} to ${data.to}.`);
    line(
      data.removedSource
        ? "The pass entry was removed."
        : "The pass entry was kept; remove it later with --remove-source --confirm <entry> --yes.",
    );
  });
  return result;
}
export interface KeygenResult {
  created: boolean;
  path: string;
  env: string;
}

// Writes a fresh random session key for headless hosts. The key goes only into the file (0600,
// exclusive, never overwritten) and is never printed: the output names the path and the variable
// to set.
export function keygen(ctx: SessionCommandContext, out: string): KeygenResult {
  const { paths, render, writeErr } = ctx;
  const file = path.resolve(out);
  const key = randomBytes(SESSION_KEY_BYTES);
  try {
    ensurePrivateDir(path.dirname(file));
    writePrivateFile(file, `${key.toString("base64")}\n`, { exclusive: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "EEXIST") {
      throw new ConfigError(`${file} already exists; keygen never overwrites a key file.`);
    }
    throw new ConfigError(`Could not write the key file ${file}.`, err);
  } finally {
    key.fill(0);
  }
  const rel = path.relative(paths.configDir, file);
  if (rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel)) {
    writeErr(
      "alexactl: the key file is inside the config dir, so key and ciphertext would travel " +
        "together (plaintext equivalent); keep it elsewhere\n",
    );
  }
  const result: KeygenResult = { created: true, path: file, env: ENV_KEY_FILE_VAR };
  render.print(result, (data, line) => {
    line(`Wrote a new session key to ${data.path} (owner only).`);
    line(`Use it with: export ${data.env}=${data.path}`);
    line("The key is not shown. Anyone who can read this file can read your session file.");
  });
  return result;
}

export interface ExportContext {
  store: SessionStore;
  render: Renderer;
  // The session itself goes here (stdout); notices go to writeErr.
  write: (text: string) => void;
  writeErr: (text: string) => void;
}

export interface ExportResult {
  applied: boolean;
}

// Prints the stored session as one line of JSON, to carry it to a machine where the login proxy
// cannot run ("login --session-file" or "--session-stdin" there). The session is a credential
// (cookies, refresh token, device private key), so nothing is printed without --yes, the warning
// goes to stderr, and an incomplete session is refused because the importer would refuse it too.
export async function exportSession(
  ctx: ExportContext,
  opts: { yes?: boolean },
): Promise<ExportResult> {
  const { store, render, write, writeErr } = ctx;
  if (!opts.yes) {
    const result = { applied: false };
    render.print(result, (_data, line) => {
      line("Dry run: would print the stored session as JSON on stdout.");
      line("The session is a credential: anyone who holds it controls the Alexa account session.");
      line("Nothing was printed. Add --yes to apply, and redirect stdout to a private file.");
    });
    return result;
  }
  const session = await store.load();
  if (!session) throw new AuthExpiredError('No session found. Run "alexactl login" first.');
  const complete = validateCompleteSession(session);
  writeErr(
    "alexactl: WARNING: the JSON on stdout is a credential (cookies, refresh token, device private key). " +
      "Write it to a private file (umask 077), move it over a trusted channel and delete it afterwards.\n",
  );
  write(`${JSON.stringify(complete)}\n`);
  return { applied: true };
}
