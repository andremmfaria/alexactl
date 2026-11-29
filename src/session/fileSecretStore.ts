import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { writeFileAtomic, type AtomicFsDeps } from "../utils/atomicFs.js";
import { AuthExpiredError, ConfigError } from "../utils/errors.js";
import { ensurePrivateDir } from "../utils/privateFs.js";
import type { KeyProvider } from "./keyProvider.js";
import type { Probe, SecretStore } from "./secretStore.js";

const FORMAT_VERSION = 1;
const ALG = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_FILE_BYTES = 1024 * 1024;
const FIELDS = ["v", "alg", "kid", "iv", "tag", "ct"] as const;

interface Envelope {
  v: number;
  alg: string;
  kid: string;
  iv: string;
  tag: string;
  ct: string;
}

function keyId(key: Buffer): string {
  return createHash("sha256").update(key).digest().subarray(0, 8).toString("hex");
}

// Binds the header so editing v, alg or kid fails authentication instead of merely failing to
// parse. The key id is cleartext in the file, so it is not a secret.
function aad(v: number, alg: string, kid: string): Buffer {
  return Buffer.concat([
    Buffer.from("alexactl-session"),
    Buffer.from([0]),
    Buffer.from(String(v)),
    Buffer.from([0]),
    Buffer.from(alg),
    Buffer.from([0]),
    Buffer.from(kid),
  ]);
}

// Encrypted session file. The key comes from a KeyProvider; messages never carry the key, the
// key id, ciphertext or session text.
export class FileSecretStore implements SecretStore {
  readonly id = "file" as const;
  private chain: Promise<void> = Promise.resolve();
  private readonly name: string;

  constructor(
    readonly location: string,
    private readonly keys: KeyProvider,
    private readonly deps: AtomicFsDeps = {},
  ) {
    this.name = path.basename(location);
  }

  async probe(): Promise<Probe> {
    try {
      await fs.stat(this.location);
      return { available: true, detail: `${this.name} exists` };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") {
        return { available: false, detail: `${this.name} does not exist` };
      }
      throw err;
    }
  }

  private invalid(): AuthExpiredError {
    return new AuthExpiredError(
      `${this.name} is not a valid session file; run alexactl login to replace it`,
    );
  }

  private parseEnvelope(raw: string): Envelope {
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw this.invalid();
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      throw this.invalid();
    const obj = parsed as Record<string, unknown>;
    const v = obj["v"];
    if (typeof v === "number" && Number.isInteger(v) && v > FORMAT_VERSION) {
      throw new ConfigError(
        `${this.name} was written by a newer alexactl (format v${v}); upgrade alexactl, the file was not touched`,
      );
    }
    const keys = Object.keys(obj);
    if (keys.length !== FIELDS.length || !FIELDS.every((f) => keys.includes(f))) {
      throw this.invalid();
    }
    if (v !== FORMAT_VERSION || obj["alg"] !== ALG) throw this.invalid();
    for (const f of ["kid", "iv", "tag", "ct"] as const) {
      if (typeof obj[f] !== "string") throw this.invalid();
    }
    return obj as unknown as Envelope;
  }

  async get(): Promise<string | null> {
    let raw: string;
    try {
      const stat = await fs.stat(this.location);
      if (stat.size > MAX_FILE_BYTES) throw this.invalid();
      raw = await fs.readFile(this.location, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
    const env = this.parseEnvelope(raw);
    const key = await this.keys.getKey();
    if (key === null) {
      throw new ConfigError(
        `${this.name} exists but no session key is available, and no key was created. ` +
          "Set ALEXACTL_SESSION_KEY (base64, 32 bytes), set ALEXACTL_SESSION_KEY_FILE, " +
          "or restore the OS keyring entry (service alexactl). The file was not touched.",
      );
    }
    try {
      if (keyId(key) !== env.kid) {
        throw new AuthExpiredError(
          `${this.name} was encrypted with a different key than the active key source ` +
            `(${this.keys.id}); check ALEXACTL_SESSION_KEY or the key file, or run alexactl login to replace it`,
        );
      }
      const iv = Buffer.from(env.iv, "base64");
      const tag = Buffer.from(env.tag, "base64");
      if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw this.corrupted();
      try {
        const decipher = createDecipheriv(ALG, key, iv, { authTagLength: TAG_BYTES });
        decipher.setAAD(aad(env.v, env.alg, env.kid));
        decipher.setAuthTag(tag);
        const plain = Buffer.concat([
          decipher.update(Buffer.from(env.ct, "base64")),
          decipher.final(),
        ]);
        return plain.toString("utf8");
      } catch {
        throw this.corrupted();
      }
    } finally {
      // Best effort only: Node cannot zeroize strings or guarantee no copies.
      key.fill(0);
    }
  }

  private corrupted(): AuthExpiredError {
    return new AuthExpiredError(
      `${this.name} is corrupted or was modified; run alexactl login to replace it`,
    );
  }

  // Saves in one process are serialised so overlapping background refreshes cannot interleave.
  // Across processes the last writer wins.
  set(value: string): Promise<void> {
    const run = this.chain.then(() => this.write(value));
    this.chain = run.catch(() => undefined);
    return run;
  }

  private async write(value: string): Promise<void> {
    // Key first (created and read back where the provider can), then encrypt, then the atomic
    // write: a crash in between leaves only an unused key, never a file without its key.
    const key = await this.keys.getOrCreateKey();
    try {
      const kid = keyId(key);
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALG, key, iv, { authTagLength: TAG_BYTES });
      cipher.setAAD(aad(FORMAT_VERSION, ALG, kid));
      const ct = Buffer.concat([cipher.update(value, "utf8"), cipher.final()]);
      const envelope: Envelope = {
        v: FORMAT_VERSION,
        alg: ALG,
        kid,
        iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"),
        ct: ct.toString("base64"),
      };
      ensurePrivateDir(path.dirname(this.location));
      await writeFileAtomic(this.location, JSON.stringify(envelope), this.deps);
    } finally {
      key.fill(0);
    }
  }
}
