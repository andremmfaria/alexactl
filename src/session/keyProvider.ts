import { createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { ConfigError, KeyringError, errorMessage } from "../utils/errors.js";
import type { Probe } from "./secretStore.js";

export const SESSION_KEY_BYTES = 32;
export const ENV_KEY_VAR = "ALEXACTL_SESSION_KEY";
export const ENV_KEY_FILE_VAR = "ALEXACTL_SESSION_KEY_FILE";

export interface KeyProvider {
  readonly id: "env" | "keyfile" | "keyring";
  // Presence and length only. The detail never contains key material.
  probe(): Promise<Probe>;
  // null ONLY when no entry exists. Any other failure throws. A wrong length is a ConfigError.
  // Every call returns a fresh Buffer the caller owns (and may zero).
  getKey(): Promise<Buffer | null>;
  // Returns the key, creating it where the provider can. env and keyfile never create and throw
  // ConfigError when the key is absent.
  getOrCreateKey(): Promise<Buffer>;
}

const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;

// Messages name the source and the expected shape, never the value or its actual length.
export function parseKey(text: string, source: string): Buffer {
  const trimmed = text.trim();
  const key = BASE64.test(trimmed) ? Buffer.from(trimmed, "base64") : null;
  if (key === null || key.length !== SESSION_KEY_BYTES) {
    throw new ConfigError(
      `The session key from ${source} is not valid: expected base64 of exactly ${SESSION_KEY_BYTES} bytes. ` +
        'Generate one with "alexactl session keygen --out <file>".',
    );
  }
  return key;
}

function absentError(source: string): ConfigError {
  return new ConfigError(`No session key is available from ${source}.`);
}

export function envKeyProvider(env: NodeJS.ProcessEnv = process.env): KeyProvider | null {
  const raw = env[ENV_KEY_VAR];
  if (!raw || raw.trim() === "") return null;
  const source = ENV_KEY_VAR;
  return {
    id: "env",
    // eslint-disable-next-line @typescript-eslint/require-await -- KeyProvider is async; a parse error must stay a rejection, not a sync throw
    async probe() {
      try {
        parseKey(raw, source);
        return { available: true, detail: `${source} is set` };
      } catch {
        return { available: false, detail: `${source} is set but is not a valid key` };
      }
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- KeyProvider is async; a parse error must stay a rejection, not a sync throw
    async getKey() {
      return parseKey(raw, source);
    },
    // eslint-disable-next-line @typescript-eslint/require-await -- KeyProvider is async; a parse error must stay a rejection, not a sync throw
    async getOrCreateKey() {
      return parseKey(raw, source);
    },
  };
}

export function keyFileProvider(env: NodeJS.ProcessEnv = process.env): KeyProvider | null {
  const file = env[ENV_KEY_FILE_VAR];
  if (!file || file.trim() === "") return null;
  const source = `${ENV_KEY_FILE_VAR} (${file})`;
  async function read(): Promise<string | null> {
    try {
      return await fs.readFile(file as string, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new ConfigError(`Could not read the session key file ${file}.`, err);
    }
  }
  return {
    id: "keyfile",
    async probe() {
      const text = await read().catch(() => undefined);
      if (text === undefined) return { available: false, detail: `${file} is not readable` };
      if (text === null) return { available: false, detail: `${file} does not exist` };
      try {
        parseKey(text, source);
        return { available: true, detail: `key file ${file} is present` };
      } catch {
        return { available: false, detail: `key file ${file} does not hold a valid key` };
      }
    },
    async getKey() {
      const text = await read();
      return text === null ? null : parseKey(text, source);
    },
    async getOrCreateKey() {
      const text = await read();
      if (text === null) throw absentError(source);
      return parseKey(text, source);
    },
  };
}

// Minimal surface of @napi-rs/keyring that this module uses, so tests inject a fake and the real
// native module is only ever loaded through a lazy dynamic import.
export interface KeyringEntry {
  getSecret(): Promise<ArrayLike<number> | null>;
  setSecret(secret: Uint8Array): Promise<void>;
  deleteCredential(): Promise<boolean>;
}
export interface KeyringModule {
  AsyncEntry: new (
    service: string,
    username: string,
    options?: { linux?: { store?: "secret-service" | "keyutils" } },
  ) => KeyringEntry;
}

export const KEYRING_SERVICE = "alexactl";
export const KEYRING_ACCOUNT = "session-key";
export const KEYRING_PROBE_TIMEOUT_MS = 5000;

// Profiles that set ALEXACTL_CONFIG_DIR get their own key so they never share one. The directory
// is normalised first (resolve, no trailing separator), so a spelling change such as a trailing
// slash cannot silently select a different key. Callers pass paths.configDir, which is already
// normalised the same way.
// The platform picks path.win32 or path.posix (as resolvePaths does), so the hash never depends on
// the host running the code; Linux and macOS values are the same as with the host path.resolve.
export function keyringAccountFor(
  configDir: string | undefined,
  platform: NodeJS.Platform = process.platform,
): string {
  if (!configDir) return KEYRING_ACCOUNT;
  const normalised = (platform === "win32" ? path.win32 : path.posix).resolve(configDir);
  const suffix = createHash("sha256").update(normalised).digest("hex").slice(0, 8);
  return `${KEYRING_ACCOUNT}:${suffix}`;
}

export interface KeyringProviderOptions {
  load?: () => Promise<KeyringModule>;
  platform?: NodeJS.Platform;
  account?: string;
  // Probe only; real getSecret and setSecret calls are never timed out (a human may be unlocking).
  probeTimeoutMs?: number;
}

async function defaultLoad(): Promise<KeyringModule> {
  return await import("@napi-rs/keyring");
}

export function keyringProvider(opts: KeyringProviderOptions = {}): KeyProvider {
  const load = opts.load ?? defaultLoad;
  const platform = opts.platform ?? process.platform;
  const account = opts.account ?? KEYRING_ACCOUNT;
  const probeTimeoutMs = opts.probeTimeoutMs ?? KEYRING_PROBE_TIMEOUT_MS;

  // Both loading and construction can throw, so they share one try with the first call.
  async function withEntry<T>(
    entryAccount: string,
    fn: (entry: KeyringEntry) => Promise<T>,
  ): Promise<T> {
    try {
      const mod = await load();
      // Pinned on every platform: the option bag is ignored off Linux, and on Linux it stops a
      // silent fallback to kernel keyutils, which does not survive a reboot.
      const entry = new mod.AsyncEntry(KEYRING_SERVICE, entryAccount, {
        linux: { store: "secret-service" },
      });
      return await fn(entry);
    } catch (err) {
      throw new KeyringError(`The OS keyring is not usable: ${errorMessage(err)}`, err);
    }
  }

  async function readKey(): Promise<Buffer | null> {
    const raw = await withEntry(account, (entry) => entry.getSecret());
    if (raw === null) return null;
    const key = Buffer.from(Array.from(raw));
    if (key.length !== SESSION_KEY_BYTES) {
      key.fill(0);
      throw new ConfigError(
        `The session key stored in the OS keyring is not ${SESSION_KEY_BYTES} bytes long.`,
      );
    }
    return key;
  }

  let creating: Promise<Buffer> | null = null;
  async function createIfAbsent(): Promise<Buffer> {
    const existing = await readKey();
    if (existing !== null) return existing;
    const fresh = randomBytes(SESSION_KEY_BYTES);
    try {
      await withEntry(account, (entry) => entry.setSecret(fresh));
    } finally {
      fresh.fill(0);
    }
    // Use what the store hands back, not what was generated, so two racing processes agree.
    const readBack = await readKey();
    if (readBack === null) {
      throw new KeyringError("The OS keyring accepted the session key but did not return it.");
    }
    return readBack;
  }

  async function runProbe(): Promise<Probe> {
    const probeAccount = `session-key-probe-${randomBytes(6).toString("hex")}`;
    try {
      await withEntry(probeAccount, async (entry) => {
        try {
          const secret = randomBytes(SESSION_KEY_BYTES);
          await entry.setSecret(secret);
          const back = await entry.getSecret();
          if (back === null) throw new Error("the probe entry could not be read back");
        } finally {
          await entry.deleteCredential().catch(() => undefined);
        }
      });
      return { available: true, detail: `OS keyring reachable (service ${KEYRING_SERVICE})` };
    } catch (err) {
      return { available: false, detail: `keyring unavailable (${errorMessage(err)})` };
    }
  }

  return {
    id: "keyring",
    async probe() {
      try {
        await load();
      } catch {
        return {
          available: false,
          detail: `keyring native module not available on ${platform}-${process.arch}`,
        };
      }
      let timer: NodeJS.Timeout | undefined;
      const timeout = new Promise<Probe>((resolve) => {
        timer = setTimeout(
          () =>
            resolve({
              available: false,
              detail:
                `keyring did not answer within ${Math.round(probeTimeoutMs / 1000)} seconds ` +
                "(locked, or waiting for an unlock prompt)",
            }),
          probeTimeoutMs,
        );
        timer.unref();
      });
      try {
        return await Promise.race([runProbe(), timeout]);
      } finally {
        clearTimeout(timer);
      }
    },
    getKey: readKey,
    getOrCreateKey() {
      creating ??= createIfAbsent().finally(() => {
        creating = null;
      });
      return creating.then((k) => Buffer.from(k));
    },
  };
}

// env, then key file, then keyring. `configDir` is the resolved config directory; it only
// changes the keyring account when ALEXACTL_CONFIG_DIR is set, so default installs keep the
// plain account.
export function chooseKeyProvider(
  env: NodeJS.ProcessEnv = process.env,
  configDir?: string,
): KeyProvider {
  const override = env["ALEXACTL_CONFIG_DIR"];
  return (
    envKeyProvider(env) ??
    keyFileProvider(env) ??
    keyringProvider({ account: keyringAccountFor(override ? (configDir ?? override) : undefined) })
  );
}
