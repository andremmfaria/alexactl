import { AlexaError, errorMessage } from "../utils/errors.js";
import { redactText } from "../utils/logging.js";
import { buildProgram, defaultDeps } from "./program.js";

export interface ExitDeps {
  streams?: { write(chunk: string, cb: () => void): unknown }[];
  exit?: (code: number) => never | void;
  exitCode?: () => number | string | null | undefined;
}

export interface PipeGuardDeps {
  streams?: Pick<NodeJS.WriteStream, "on">[];
  exit?: (code: number) => never | void;
  exitCode?: () => number | string | null | undefined;
}

// A reader that closes early (`alexactl session export --yes | head -1`) makes the next write fail
// with EPIPE, which Node raises as an unhandled 'error' event and a stack trace. Exit quietly
// instead: nothing more is written to either stream, so no partial output or secret can leak.
// The status is 0 (a closed pipe is the reader's choice, as in most CLIs; 141 is a shell
// convention that does not exist on Windows). A failure status already set is kept, and any other
// stream error is rethrown so it stays as loud as it was without the listener.
export function installPipeGuard(deps: PipeGuardDeps = {}): void {
  const streams = deps.streams ?? [process.stdout, process.stderr];
  // process.exit does not use `this`, so passing it unbound is safe.
  // eslint-disable-next-line @typescript-eslint/unbound-method
  const exit = deps.exit ?? process.exit;
  const exitCode = deps.exitCode ?? (() => process.exitCode);
  for (const stream of streams) {
    stream.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code !== "EPIPE") throw err;
      exit(Number(exitCode() ?? 0));
    });
  }
}

// Exits explicitly once stdout and stderr have flushed. An abandoned native call (a keyring probe
// that never answered) can leave a pending promise that would otherwise keep the process alive.
export async function exitWhenFlushed(deps: ExitDeps = {}): Promise<void> {
  const streams = deps.streams ?? [process.stdout, process.stderr];
  await Promise.all(
    streams.map((s) => new Promise<void>((resolve) => s.write("", () => resolve()))),
  );
  const raw = (deps.exitCode ?? (() => process.exitCode))();
  (deps.exit ?? process.exit)(Number(raw ?? 0));
}

// Maps every failure to one stderr line (plus operator advice) and a process exit code.
export async function main(argv: string[]): Promise<void> {
  try {
    await buildProgram(defaultDeps()).parseAsync(argv);
  } catch (err) {
    process.stderr.write(`alexactl: ${redactText(errorMessage(err))}\n`);
    if (err instanceof AlexaError && err.hint) {
      process.stderr.write(`hint: ${redactText(err.hint)}\n`);
    }
    process.exitCode = err instanceof AlexaError ? err.exitCode : 1;
  }
}
