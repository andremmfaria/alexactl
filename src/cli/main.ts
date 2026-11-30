import { AlexaError, errorMessage } from "../utils/errors.js";
import { redactText } from "../utils/logging.js";
import { buildProgram, defaultDeps } from "./program.js";

export interface ExitDeps {
  streams?: { write(chunk: string, cb: () => void): unknown }[];
  exit?: (code: number) => never | void;
  exitCode?: () => number | string | null | undefined;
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
