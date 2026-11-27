import { AlexaError, errorMessage } from "../utils/errors.js";
import { buildProgram, defaultDeps } from "./program.js";

// Maps every failure to one stderr line (plus operator advice) and a process exit code.
export async function main(argv: string[]): Promise<void> {
  try {
    await buildProgram(defaultDeps()).parseAsync(argv);
  } catch (err) {
    process.stderr.write(`alexactl: ${errorMessage(err)}\n`);
    if (err instanceof AlexaError && err.hint) process.stderr.write(`hint: ${err.hint}\n`);
    process.exitCode = err instanceof AlexaError ? err.exitCode : 1;
  }
}
