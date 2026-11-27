import type { AlexaGateway, WriteOutcome } from "../utils/types.js";
import { SKIP_MESSAGES } from "../utils/types.js";

export interface Renderer {
  readonly json: boolean;
  // JSON mode prints `data` as JSON; human mode uses `human` when given, else the same JSON.
  print<T>(data: T, human?: (data: T, line: (text: string) => void) => void): void;
  // Human-only line (suppressed in --json mode).
  line(text: string): void;
}

export interface CommandContext {
  gateway: AlexaGateway;
  render: Renderer;
}

export function createRenderer(options: {
  json: boolean;
  write: (text: string) => void;
}): Renderer {
  const { json, write } = options;
  const dump = (data: unknown) => write(JSON.stringify(data, null, 2) + "\n");
  return {
    json,
    print(data, human) {
      if (json || !human) return dump(data);
      human(data, (text) => write(text + "\n"));
    },
    line(text) {
      if (!json) write(text + "\n");
    },
  };
}

export interface PrintedOutcome {
  applied: boolean;
  result?: unknown;
}

// Prints a write outcome. A skipped write is never reported as applied, and the planned request
// (experimental adapters) is shown so it can be inspected before --yes.
export function printOutcome(
  render: Renderer,
  outcome: WriteOutcome<unknown>,
  base: Record<string, unknown>,
): PrintedOutcome {
  if (!outcome.applied) {
    const [request, ...more] = outcome.preview;
    render.print({
      applied: false,
      ...base,
      // One request prints as `request`; a multi call write (one id per call) prints them all.
      ...(request ? (more.length === 0 ? { request } : { requests: outcome.preview }) : {}),
      reason: SKIP_MESSAGES[outcome.reason],
    });
    return { applied: false };
  }
  const withResult = outcome.result !== undefined;
  render.print({ applied: true, ...base, ...(withResult ? { result: outcome.result } : {}) });
  return withResult ? { applied: true, result: outcome.result } : { applied: true };
}
