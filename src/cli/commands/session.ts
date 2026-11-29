import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { FileSecretStore } from "../../session/fileSecretStore.js";
import { chooseKeyProvider, type KeyProvider } from "../../session/keyProvider.js";
import { passClient, passRemover, type PassClient, type PassRemover } from "../../session/pass.js";
import type { AtomicFsDeps } from "../../utils/atomicFs.js";
import type { Config } from "../../utils/config.js";
import {
  AuthExpiredError,
  ConfigError,
  UsageError,
  VerificationFailedError,
} from "../../utils/errors.js";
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
