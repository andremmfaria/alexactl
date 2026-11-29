import { randomBytes } from "node:crypto";
import { promises as nodeFs } from "node:fs";
import path from "node:path";

export interface AtomicFsDeps {
  fs?: Pick<typeof nodeFs, "writeFile" | "open" | "rename" | "unlink">;
  // Best effort durability of the rename; skipped on win32 where directories cannot be opened.
  syncDir?: (dir: string) => Promise<void>;
  // Retry waits go through this so tests never wait real time.
  sleep?: (ms: number) => Promise<void>;
  platform?: NodeJS.Platform;
}

const RENAME_ATTEMPTS = 5;
const RENAME_WAIT_MS = 50;
const RETRYABLE = new Set(["EPERM", "EBUSY", "EACCES"]);

function realSleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function realSyncDir(dir: string): Promise<void> {
  const handle = await nodeFs.open(dir, "r");
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

function errCode(err: unknown): string | undefined {
  return (err as NodeJS.ErrnoException | null)?.code;
}

// Writes to a unique temp file in the same directory (0o600, fsync), then renames over the
// target, so a reader sees the old or the new content and never a partial file. On win32 the
// rename can fail transiently while an antivirus scanner or indexer holds the target, so it is
// retried. The temp file is removed on any failure, but only if this call created it.
export async function writeFileAtomic(
  file: string,
  data: string | Buffer,
  deps: AtomicFsDeps = {},
): Promise<void> {
  const fs = deps.fs ?? nodeFs;
  const sleep = deps.sleep ?? realSleep;
  const platform = deps.platform ?? process.platform;
  const tmp = `${file}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`;
  let created = false;
  try {
    const handle = await fs.open(tmp, "wx", 0o600);
    created = true;
    try {
      await handle.writeFile(data);
      await handle.sync();
    } finally {
      await handle.close();
    }
    for (let attempt = 1; ; attempt++) {
      try {
        await fs.rename(tmp, file);
        if (platform !== "win32") {
          await (deps.syncDir ?? realSyncDir)(path.dirname(file)).catch(() => undefined);
        }
        return;
      } catch (err) {
        const code = errCode(err);
        const retry =
          platform === "win32" &&
          code !== undefined &&
          RETRYABLE.has(code) &&
          attempt < RENAME_ATTEMPTS;
        if (!retry) throw err;
        await sleep(RENAME_WAIT_MS);
      }
    }
  } catch (err) {
    if (created) await fs.unlink(tmp).catch(() => undefined);
    throw err;
  }
}
