import { expect } from "@jest/globals";
import fs from "node:fs";

// POSIX: the permission bits are exactly 0600 (file) or 0700 (dir). win32: Node ignores mode
// arguments, so only check that the path exists, is the right kind and is not a symlink.
export function expectPrivateMode(target: string, kind: "file" | "dir"): void {
  const stat = fs.lstatSync(target);
  expect(stat.isSymbolicLink()).toBe(false);
  expect(kind === "file" ? stat.isFile() : stat.isDirectory()).toBe(true);
  if (process.platform === "win32") return;
  expect(stat.mode & 0o777).toBe(kind === "file" ? 0o600 : 0o700);
}
