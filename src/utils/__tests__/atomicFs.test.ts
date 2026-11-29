import { promises as fs, mkdtempSync, rmSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "@jest/globals";
import { writeFileAtomic, type AtomicFsDeps } from "../atomicFs.js";

const posixOnly = process.platform === "win32" ? test.skip : test;

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-atomic-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
});

test("writes a new file and replaces existing content", async () => {
  const file = path.join(dir, "a.txt");
  await writeFileAtomic(file, "one");
  await writeFileAtomic(file, "two");
  expect(await fs.readFile(file, "utf8")).toBe("two");
});

test("accepts a Buffer", async () => {
  const file = path.join(dir, "b.bin");
  await writeFileAtomic(file, Buffer.from([1, 2, 3]));
  expect([...(await fs.readFile(file))]).toEqual([1, 2, 3]);
});

test("leaves no temp file behind on success", async () => {
  const file = path.join(dir, "a.txt");
  await writeFileAtomic(file, "x");
  expect(await fs.readdir(dir)).toEqual(["a.txt"]);
});

test("keeps the old file intact and removes the temp file when the write throws", async () => {
  const file = path.join(dir, "a.txt");
  await writeFileAtomic(file, "old");
  const deps: AtomicFsDeps = {
    fs: {
      ...fs,
      open: async (...args: Parameters<typeof fs.open>) => {
        const handle = await fs.open(...args);
        handle.writeFile = async () => {
          throw new Error("disk full");
        };
        return handle;
      },
    },
  };
  await expect(writeFileAtomic(file, "new", deps)).rejects.toThrow("disk full");
  expect(await fs.readFile(file, "utf8")).toBe("old");
  expect(await fs.readdir(dir)).toEqual(["a.txt"]);
});

test("concurrent writes to the same path do not collide", async () => {
  const file = path.join(dir, "a.txt");
  const values = Array.from({ length: 20 }, (_, i) => `v${i}`);
  await Promise.all(values.map((v) => writeFileAtomic(file, v)));
  expect(values).toContain(await fs.readFile(file, "utf8"));
  expect(await fs.readdir(dir)).toEqual(["a.txt"]);
});

function flakyRename(failures: number, code: string): { deps: AtomicFsDeps; waits: number[] } {
  let left = failures;
  const waits: number[] = [];
  return {
    waits,
    deps: {
      platform: "win32",
      sleep: async (ms) => void waits.push(ms),
      fs: {
        ...fs,
        rename: async (from, to) => {
          if (left-- > 0) throw Object.assign(new Error("busy"), { code });
          await fs.rename(from, to);
        },
      },
    },
  };
}

test("win32 retries rename on EPERM with an injected sleep", async () => {
  const file = path.join(dir, "a.txt");
  const { deps, waits } = flakyRename(2, "EPERM");
  await writeFileAtomic(file, "ok", deps);
  expect(await fs.readFile(file, "utf8")).toBe("ok");
  expect(waits).toEqual([50, 50]);
});

test("win32 gives up after five rename attempts and cleans the temp file", async () => {
  const file = path.join(dir, "a.txt");
  const { deps, waits } = flakyRename(10, "EBUSY");
  await expect(writeFileAtomic(file, "x", deps)).rejects.toThrow("busy");
  expect(waits).toHaveLength(4);
  expect(await fs.readdir(dir)).toEqual([]);
});

test("non win32 does not retry rename", async () => {
  const file = path.join(dir, "a.txt");
  const { deps, waits } = flakyRename(1, "EPERM");
  await expect(writeFileAtomic(file, "x", { ...deps, platform: "linux" })).rejects.toThrow("busy");
  expect(waits).toEqual([]);
});

test("win32 does not retry other error codes", async () => {
  const file = path.join(dir, "a.txt");
  const { deps, waits } = flakyRename(1, "ENOENT");
  await expect(writeFileAtomic(file, "x", deps)).rejects.toThrow("busy");
  expect(waits).toEqual([]);
});

posixOnly("the written file has mode 0600", async () => {
  const file = path.join(dir, "a.txt");
  await writeFileAtomic(file, "x");
  expect(statSync(file).mode & 0o777).toBe(0o600);
});

test("an open failure does not unlink a temp path this call did not create", async () => {
  const file = path.join(dir, "a.txt");
  const unlinked: string[] = [];
  const deps: AtomicFsDeps = {
    fs: {
      ...fs,
      open: async () => {
        throw Object.assign(new Error("exists"), { code: "EEXIST" });
      },
      unlink: async (p) => void unlinked.push(String(p)),
    },
  };
  await expect(writeFileAtomic(file, "x", deps)).rejects.toThrow("exists");
  expect(unlinked).toEqual([]);
});

test("a failure after the temp file was created unlinks it", async () => {
  const file = path.join(dir, "a.txt");
  const unlinked: string[] = [];
  const deps: AtomicFsDeps = {
    fs: {
      ...fs,
      rename: async () => {
        throw new Error("nope");
      },
      unlink: async (p) => {
        unlinked.push(String(p));
        await fs.unlink(p);
      },
    },
  };
  await expect(writeFileAtomic(file, "x", deps)).rejects.toThrow("nope");
  expect(unlinked).toHaveLength(1);
  expect(unlinked[0]).toMatch(/a\.txt\.\d+\.[0-9a-f]{12}\.tmp$/);
});

test("the parent directory is synced after the rename on posix, never on win32", async () => {
  const file = path.join(dir, "a.txt");
  const synced: string[] = [];
  const syncDir = async (d: string) => void synced.push(d);
  await writeFileAtomic(file, "x", { platform: "linux", syncDir });
  expect(synced).toEqual([dir]);
  await writeFileAtomic(file, "y", { platform: "win32", syncDir });
  expect(synced).toEqual([dir]);
});

test("a failing directory sync does not fail the write", async () => {
  const file = path.join(dir, "a.txt");
  await writeFileAtomic(file, "x", {
    platform: "linux",
    syncDir: async () => {
      throw new Error("EINVAL");
    },
  });
  expect(await fs.readFile(file, "utf8")).toBe("x");
});
