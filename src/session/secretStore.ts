export type BackendId = "pass" | "file";

// detail never contains secret material (no key, key id, ciphertext or session text).
export interface Probe {
  available: boolean;
  detail: string;
}

// A place that holds the serialized session. Deliberately has no remove(): the file store shares
// its key across config dirs and the pass removal is a separate, migrate-only interface.
export interface SecretStore {
  readonly id: BackendId;
  // Pass entry name or file path, shown by doctor.
  readonly location: string;
  // Presence only: never decrypts and never prompts.
  probe(): Promise<Probe>;
  // null only when nothing is stored.
  get(): Promise<string | null>;
  set(value: string): Promise<void>;
}
