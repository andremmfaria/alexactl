import os from "node:os";
import path from "node:path";
import { ConfigError } from "./errors.js";

export interface PathInput {
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  home: string;
}

export interface Paths {
  configDir: string;
  configFile: string; // <configDir>/config.json
  snapshotsDir: string; // <configDir>/snapshots
  auditFile: string; // <configDir>/audit.jsonl
  sessionFile: string; // <configDir>/session.enc
}

// Rules (decision D3): ALEXACTL_CONFIG_DIR wins and means "everything lives here". Windows uses
// %LOCALAPPDATA%\alexactl (never roaming). Linux and macOS keep ~/.config/alexactl. XDG_CONFIG_HOME
// is deliberately not read. The platform picks path.win32 or path.posix so tests on any host can
// cover every platform.
export function resolvePaths(input: Partial<PathInput> = {}): Paths {
  const platform = input.platform ?? process.platform;
  const env = input.env ?? process.env;
  const home = input.home ?? os.homedir();
  const p = platform === "win32" ? path.win32 : path.posix;

  const configDir = (() => {
    // An empty value counts as unset, as it always did.
    const override = env["ALEXACTL_CONFIG_DIR"];
    if (override) {
      if (!p.isAbsolute(override)) {
        throw new ConfigError(`ALEXACTL_CONFIG_DIR must be an absolute path, got "${override}".`);
      }
      // Resolved and stripped of trailing separators so "/x/y" and "/x/y/" are one directory;
      // the keyring account is derived from this same value.
      return p.resolve(override);
    }
    if (platform === "win32") {
      const local = env["LOCALAPPDATA"];
      const base = local && p.isAbsolute(local) ? local : p.join(home, "AppData", "Local");
      return p.join(base, "alexactl");
    }
    return p.join(home, ".config", "alexactl");
  })();

  return {
    configDir,
    configFile: p.join(configDir, "config.json"),
    snapshotsDir: p.join(configDir, "snapshots"),
    auditFile: p.join(configDir, "audit.jsonl"),
    sessionFile: p.join(configDir, "session.enc"),
  };
}
