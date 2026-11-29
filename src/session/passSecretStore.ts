import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { ConfigError } from "../utils/errors.js";
import { passClient, type PassClient } from "./pass.js";
import type { Probe, SecretStore } from "./secretStore.js";

export const PASS_PROBE_TIMEOUT_MS = 5000;

export interface PassSecretStoreDeps {
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  home?: string;
  // Resolves true when `pass --version` answers. The default kills the child on timeout.
  passResponds?: () => Promise<boolean>;
  fileExists?: (file: string) => boolean;
}

// True when `pass --version` answers within the probe timeout (the child is killed after it).
export function passResponds(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile("pass", ["--version"], { timeout: PASS_PROBE_TIMEOUT_MS }, (err) =>
      resolve(err === null),
    );
  });
}

// Adapter over the unchanged PassClient. The value is stored exactly as handed over, so the
// legacy entry stays byte for byte what it was before the SecretStore split.
export class PassSecretStore implements SecretStore {
  readonly id = "pass" as const;
  readonly location: string;
  private readonly deps: PassSecretStoreDeps;

  constructor(
    private readonly entryName: string,
    private readonly pass: PassClient = passClient,
    deps: PassSecretStoreDeps = {},
  ) {
    if ((deps.platform ?? process.platform) === "win32") {
      throw new ConfigError(
        'The "pass" secret backend is not available on Windows; use the file backend.',
      );
    }
    this.location = entryName;
    this.deps = deps;
  }

  // Presence only: pass answers --version and the entry file exists. Never runs `pass show`, so
  // it cannot trigger a pinentry prompt.
  async probe(): Promise<Probe> {
    const responds = await (this.deps.passResponds ?? passResponds)();
    if (!responds) return { available: false, detail: "the pass command is not available" };
    const env = this.deps.env ?? process.env;
    const home = this.deps.home ?? homedir();
    // pass exists on Unix only (win32 is refused in the constructor), so these are always posix.
    const storeDir = env["PASSWORD_STORE_DIR"] || path.posix.join(home, ".password-store");
    const entryFile = path.posix.join(storeDir, `${this.entryName}.gpg`);
    const exists = (this.deps.fileExists ?? existsSync)(entryFile);
    return exists
      ? { available: true, detail: `pass entry ${this.entryName} exists` }
      : { available: false, detail: `pass entry ${this.entryName} does not exist` };
  }

  get(): Promise<string | null> {
    return this.pass.passShow(this.entryName);
  }

  set(value: string): Promise<void> {
    return this.pass.passInsertMultiline(this.entryName, value);
  }
}
