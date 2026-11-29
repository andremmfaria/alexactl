import { promises as fs } from "node:fs";
import { ConfigError } from "../utils/errors.js";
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
    async probe() {
      try {
        parseKey(raw, source);
        return { available: true, detail: `${source} is set` };
      } catch {
        return { available: false, detail: `${source} is set but is not a valid key` };
      }
    },
    async getKey() {
      return parseKey(raw, source);
    },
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
