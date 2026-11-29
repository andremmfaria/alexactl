import { spawn } from "node:child_process";
import { AlexaError } from "../utils/errors.js";

export interface PassClient {
  passShow(entryName: string): Promise<string | null>;
  passInsertMultiline(entryName: string, content: string): Promise<void>;
}

// Kept apart from PassClient so existing PassClient fakes keep compiling. Used only by the
// explicit migrate command, never by the store itself.
export interface PassRemover {
  passRemove(entryName: string): Promise<void>;
}

// Thin wrapper around the `pass` CLI. The captured session never passes through argv or an env
// var (readable by other local processes): it goes over stdin to `pass insert` and comes back
// over stdout from `pass show`. No shell is involved.
function run(args: string[], input?: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("pass", args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d: Buffer) => (stdout += d.toString("utf8")));
    child.stderr.on("data", (d: Buffer) => (stderr += d.toString("utf8")));
    child.on("error", (err) =>
      reject(new AlexaError(`Failed to run pass: ${err.message}`, { cause: err })),
    );
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new AlexaError(`pass ${args.join(" ")} exited ${code}: ${stderr.trim()}`));
        return;
      }
      resolve(stdout);
    });
    if (input !== undefined) child.stdin.write(input);
    child.stdin.end();
  });
}

export const passClient: PassClient = {
  async passShow(entryName) {
    try {
      return await run(["show", entryName]);
    } catch (err) {
      if (/not in the password store/i.test((err as Error).message)) return null;
      throw err;
    }
  },
  // `-m -f` reads the full multiline secret from stdin and overwrites without a prompt.
  async passInsertMultiline(entryName, content) {
    await run(["insert", "-m", "-f", entryName], content);
  },
};

export const passRemover: PassRemover = {
  // `rm -f` skips the confirmation prompt; the caller owns the consent flow.
  async passRemove(entryName) {
    await run(["rm", "-f", entryName]);
  },
};
