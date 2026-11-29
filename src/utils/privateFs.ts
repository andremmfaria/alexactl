import fs from "node:fs";
import path from "node:path";

// Owner-only file helpers. The mode arguments apply on POSIX; on win32 Node ignores them, so the
// files inherit the profile ACLs of the directory they land in.

const DIR_MODE = 0o700;
const FILE_MODE = 0o600;

// Recursive, so missing parents are created too (with the same mode; existing ones are untouched).
export function ensurePrivateDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: DIR_MODE });
}

// `exclusive` refuses to overwrite an existing file (flag "wx"), used where a collision is a bug.
export function writePrivateFile(
  file: string,
  data: string | Buffer,
  opts: { exclusive?: boolean } = {},
): void {
  fs.writeFileSync(file, data, {
    mode: FILE_MODE,
    ...(opts.exclusive ? { flag: "wx" } : {}),
  });
}

// Appends `line` plus a newline. Creates the parent directory when missing; the file is created
// 0600 and only ever appended to.
export function appendPrivateLine(file: string, line: string): void {
  ensurePrivateDir(path.dirname(file));
  fs.appendFileSync(file, `${line}\n`, { mode: FILE_MODE });
}
