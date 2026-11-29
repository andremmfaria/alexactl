import { existsSync } from "node:fs";
import type { AtomicFsDeps } from "../utils/atomicFs.js";
import type { Config } from "../utils/config.js";
import { AuthExpiredError, ConfigError, KeyringError, errorMessage } from "../utils/errors.js";
import type { Paths } from "../utils/paths.js";
import { FileSecretStore } from "./fileSecretStore.js";
import { chooseKeyProvider, type KeyProvider } from "./keyProvider.js";
import { passClient } from "./pass.js";
import { PassSecretStore, passResponds } from "./passSecretStore.js";
import type { BackendId, Probe, SecretStore } from "./secretStore.js";
import { createSessionStoreFrom, type SessionStore } from "./sessionStore.js";

export const SELECT_PROBE_TIMEOUT_MS = 5000;

export interface StoreSelectionInfo {
  backend: BackendId;
  // Pass entry name or file path.
  location: string;
  reason: string;
  keySource?: KeyProvider["id"];
  // True for the pre-existing pass entry (kept working, not a defect).
  legacy: boolean;
  notes: string[];
}

export interface StoreSelection {
  store: SessionStore;
  info: StoreSelectionInfo;
}

export interface SelectDeps {
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  fileExists?: (file: string) => boolean;
  makePass?: (entryName: string) => SecretStore;
  // True when the pass binary answers; independent of whether an entry exists.
  passResponds?: () => Promise<boolean>;
  makeKeys?: () => KeyProvider;
  probeTimeoutMs?: number;
  atomic?: AtomicFsDeps;
}

// Probes never decrypt and are abandoned after the timeout (a pending native call cannot be
// cancelled, so the CLI exits explicitly). A throwing probe is reported as unavailable.
export async function probeWithTimeout(
  run: () => Promise<Probe>,
  timeoutMs: number,
  what: string,
): Promise<Probe> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<Probe>((resolve) => {
    timer = setTimeout(
      () =>
        resolve({
          available: false,
          detail: `${what} did not answer within ${Math.round(timeoutMs / 1000)} seconds`,
        }),
      timeoutMs,
    );
    timer.unref();
  });
  try {
    return await Promise.race([
      run().catch((err: unknown) => ({ available: false, detail: errorMessage(err) })),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

function noBackendError(keyDetail: string): ConfigError {
  return new ConfigError(
    "No place to keep the session is available. Pick one: " +
      "(1) install and unlock an OS keyring (Windows Credential Manager, macOS Keychain, or a " +
      "Linux Secret Service such as gnome-keyring); " +
      "(2) run alexactl session keygen --out <file> and set ALEXACTL_SESSION_KEY_FILE to it; " +
      "(3) set ALEXACTL_SESSION_KEY to a base64 key of 32 bytes; " +
      "(4) on Linux and macOS, use pass with secretBackend set to pass. " +
      "The keyring cannot be reached from scheduled tasks that run while logged off, from " +
      "services, or from SSH sessions without a D-Bus session bus. " +
      `Key source check: ${keyDetail}.`,
  );
}

// When session.enc cannot be decrypted and a legacy pass entry exists, say so: the user may only
// be missing the key, and the pass entry is still a working session.
function withPassHint(
  store: SecretStore,
  passEntryName: string,
  passPresent: () => Promise<boolean>,
): SecretStore {
  return {
    id: store.id,
    location: store.location,
    probe: () => store.probe(),
    set: (value) => store.set(value),
    async get() {
      try {
        return await store.get();
      } catch (err) {
        if (!(
          err instanceof AuthExpiredError ||
          err instanceof ConfigError ||
          err instanceof KeyringError
        )) {
          throw err;
        }
        if (!(await passPresent().catch(() => false))) throw err;
        const message =
          `${err.message} A legacy pass entry "${passEntryName}" still exists; ` +
          "set secretBackend to pass to keep using it, or restore the session key.";
        if (err instanceof AuthExpiredError) throw new AuthExpiredError(message, err);
        if (err instanceof KeyringError) throw new KeyringError(message, err);
        throw new ConfigError(message, err);
      }
    },
  };
}

export async function selectSessionStore(
  config: Config,
  paths: Paths,
  deps: SelectDeps = {},
): Promise<StoreSelection> {
  const env = deps.env ?? process.env;
  const platform = deps.platform ?? process.platform;
  const fileExists = deps.fileExists ?? existsSync;
  const timeoutMs = deps.probeTimeoutMs ?? SELECT_PROBE_TIMEOUT_MS;
  const responds = deps.passResponds ?? passResponds;
  const makePass =
    deps.makePass ??
    ((entry: string): SecretStore => new PassSecretStore(entry, passClient, { platform }));
  const makeKeys = deps.makeKeys ?? (() => chooseKeyProvider(env, paths.configDir));

  const passSelection = (reason: string, legacy = true): StoreSelection => {
    const secret = makePass(config.passEntryName);
    return {
      store: createSessionStoreFrom(secret),
      info: {
        backend: "pass",
        location: secret.location,
        reason,
        legacy,
        notes: [],
      },
    };
  };
  const fileSelection = (
    reason: string,
    keys: KeyProvider,
    secret?: SecretStore,
  ): StoreSelection => {
    const file = secret ?? new FileSecretStore(paths.sessionFile, keys, deps.atomic);
    return {
      store: createSessionStoreFrom(file, { compact: true }),
      info: {
        backend: "file",
        location: file.location,
        reason,
        keySource: keys.id,
        legacy: false,
        notes: [],
      },
    };
  };

  const mode = config.secretBackend;
  if (mode === "pass") return passSelection("secretBackend is pass", false);
  if (mode === "file") return fileSelection("secretBackend is file", makeKeys());

  // auto
  const passUsable = platform !== "win32";
  if (fileExists(paths.sessionFile)) {
    const keys = makeKeys();
    const raw = new FileSecretStore(paths.sessionFile, keys, deps.atomic);
    const secret = passUsable
      ? withPassHint(raw, config.passEntryName, async () => {
          const pass = makePass(config.passEntryName);
          return (await probeWithTimeout(() => pass.probe(), timeoutMs, "pass")).available;
        })
      : raw;
    return fileSelection("session.enc exists", keys, secret);
  }
  if (passUsable) {
    const pass = makePass(config.passEntryName);
    const probe = await probeWithTimeout(() => pass.probe(), timeoutMs, "pass");
    if (probe.available) return passSelection("existing pass entry kept");
    const explicit = Boolean(env["ALEXACTL_PASS_ENTRY_NAME"]);
    if (
      explicit &&
      (
        await probeWithTimeout(
          async () => ({ available: await responds(), detail: "" }),
          timeoutMs,
          "pass",
        )
      ).available
    ) {
      return passSelection("passEntryName was set explicitly and pass is available");
    }
  }
  const keys = makeKeys();
  const keyProbe = await probeWithTimeout(() => keys.probe(), timeoutMs, "key source");
  if (keyProbe.available) return fileSelection("new install, key source available", keys);
  throw noBackendError(keyProbe.detail);
}
