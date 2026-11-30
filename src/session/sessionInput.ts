import fs from "node:fs";
import { UsageError } from "../utils/errors.js";

// The part of process.stdin this module needs, so tests can drive it with a plain stream.
export interface SessionInput extends NodeJS.ReadableStream {
  isTTY?: boolean;
  setRawMode?: (mode: boolean) => unknown;
}

export interface ReadSessionDeps {
  input?: SessionInput;
  // Prompts go here (stderr), never to stdout, so --json output stays parseable.
  write?: (text: string) => void;
}

// Upper bound so a wrong pipe (a file, a stream) cannot be read into memory without limit. A
// real session is a few KB.
const MAX_INPUT_CHARS = 65_536;

const TOO_LONG = "The input is too long to be a session.";

function checkInput(raw: string): string {
  const text = raw.trim();
  if (text === "") throw new UsageError("No session JSON was provided; nothing was read.");
  return text;
}

async function readPiped(input: SessionInput): Promise<string> {
  let text = "";
  input.setEncoding?.("utf8");
  for await (const chunk of input) {
    text += String(chunk);
    if (text.length > MAX_INPUT_CHARS) throw new UsageError(TOO_LONG);
  }
  return text;
}

// A terminal paste of one line (session export prints compact JSON). Raw mode, so nothing is
// echoed and the terminal's own line length limit does not truncate the paste.
function readHidden(input: SessionInput, write: (text: string) => void): Promise<string> {
  return new Promise((resolve, reject) => {
    let text = "";
    const finish = (error?: Error) => {
      input.removeListener("data", onData);
      input.setRawMode?.(false);
      input.pause();
      write("\n");
      if (error) reject(error);
      else resolve(text);
    };
    const onData = (chunk: Buffer | string) => {
      for (const ch of String(chunk)) {
        if (ch === "\r" || ch === "\n" || ch === "\u0004") return finish();
        if (ch === "\u0003") return finish(new UsageError("Cancelled."));
        if (ch === "\u007f" || ch === "\b") text = text.slice(0, -1);
        else if (ch >= " ") text += ch;
        if (text.length > MAX_INPUT_CHARS) return finish(new UsageError(TOO_LONG));
      }
    };
    write("Session JSON (input is hidden): ");
    input.setRawMode?.(true);
    input.setEncoding?.("utf8");
    input.on("data", onData);
    input.resume();
  });
}

// Reads the session JSON without ever taking it from argv: a hidden prompt on a terminal, all of
// stdin when piped. It is returned to the caller and never echoed or logged here.
export async function readSessionJson(deps: ReadSessionDeps = {}): Promise<string> {
  const input = deps.input ?? (process.stdin as SessionInput);
  const write = deps.write ?? ((text: string) => void process.stderr.write(text));
  const raw = input.isTTY ? await readHidden(input, write) : await readPiped(input);
  return checkInput(raw);
}

export interface ReadFileDeps {
  platform?: NodeJS.Platform;
}

// Reads a session file. On POSIX the file must not be readable by group or others (the same
// owner-only rule the stores use), checked on the open descriptor so it cannot change in between.
// Windows has no mode bits to check, so the file is read as is.
export function readSessionFile(file: string, deps: ReadFileDeps = {}): string {
  const platform = deps.platform ?? process.platform;
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch {
    throw new UsageError(`Cannot read the session file ${file}.`);
  }
  try {
    const stat = fs.fstatSync(fd);
    if (!stat.isFile()) throw new UsageError(`${file} is not a regular file.`);
    if (platform !== "win32" && (stat.mode & 0o077) !== 0) {
      throw new UsageError(
        `${file} is readable by other users (mode ${(stat.mode & 0o777).toString(8)}); a session ` +
          `is a credential. Run: chmod 600 ${file}`,
      );
    }
    if (stat.size > MAX_INPUT_CHARS * 4) throw new UsageError(TOO_LONG);
    return checkInput(fs.readFileSync(fd, "utf8"));
  } finally {
    fs.closeSync(fd);
  }
}
