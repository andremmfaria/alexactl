import Table from "cli-table3";
import type { AlexaGateway, WriteOutcome } from "../utils/types.js";
import { SKIP_MESSAGES } from "../utils/types.js";

export interface TableColumn<T> {
  header: string;
  value: (row: T) => string | number | null | undefined;
}

export interface TableOptions {
  // Terminal width in columns. Unset (not a terminal) means no truncation.
  width?: number | undefined;
  // Never truncate, whatever the width.
  wide?: boolean | undefined;
  // Bold header row. Off unless stdout is a colour capable terminal.
  color?: boolean | undefined;
}

const GAP = 2;
const MIN_COLUMN = 6;
const ELLIPSIS = "\u2026";
const BOLD = (text: string) => `\u001b[1m${text}\u001b[22m`;

// Shrinks the widest column one cell at a time until the row fits `width`, never below the header
// or MIN_COLUMN, so long ids and names give way before short columns like status.
export function fitColumnWidths(natural: number[], floors: number[], width: number): number[] {
  const widths = [...natural];
  const total = () => widths.reduce((sum, w) => sum + w, 0) + GAP * (widths.length - 1);
  while (total() > width) {
    let pick = -1;
    widths.forEach((w, i) => {
      const floor = Math.min(natural[i]!, Math.max(floors[i]!, MIN_COLUMN));
      if (w > floor && (pick === -1 || w > widths[pick]!)) pick = i;
    });
    if (pick === -1) break;
    widths[pick]!--;
  }
  return widths;
}

function cut(text: string, width: number): string {
  return text.length <= width ? text : text.slice(0, Math.max(0, width - 1)) + ELLIPSIS;
}

// Borderless aligned table: header row, then one line per row, columns separated by two spaces.
export function formatTable<T>(
  columns: TableColumn<T>[],
  rows: T[],
  options: TableOptions = {},
): string {
  const cells = rows.map((row) =>
    columns.map((c) => {
      const v = c.value(row);
      return v === null || v === undefined || v === "" ? "-" : String(v).replace(/\s+/g, " ");
    }),
  );
  const natural = columns.map((c, i) =>
    Math.max(c.header.length, ...cells.map((r) => r[i]!.length)),
  );
  const widths =
    options.wide || options.width === undefined
      ? natural
      : fitColumnWidths(
          natural,
          columns.map((c) => c.header.length),
          options.width,
        );
  const table = new Table({
    chars: {
      top: "",
      "top-mid": "",
      "top-left": "",
      "top-right": "",
      bottom: "",
      "bottom-mid": "",
      "bottom-left": "",
      "bottom-right": "",
      left: "",
      "left-mid": "",
      mid: "",
      "mid-mid": "",
      right: "",
      "right-mid": "",
      middle: "",
    },
    style: { head: [], border: [], "padding-left": 0, "padding-right": GAP },
    colWidths: widths.map((w) => w + GAP),
    truncate: ELLIPSIS,
    wordWrap: false,
  });
  const head = columns.map((c) => (options.color ? BOLD(c.header) : c.header));
  table.push(head, ...cells.map((r) => r.map((text, i) => cut(text, widths[i]!))));
  return table
    .toString()
    .split("\n")
    .map((l) => l.trimEnd())
    .join("\n");
}

export interface Renderer {
  readonly json: boolean;
  // JSON mode prints `data` as JSON; human mode uses `human` when given, else the same JSON.
  print<T>(data: T, human?: (data: T, line: (text: string) => void) => void): void;
  // Human-only line (suppressed in --json mode).
  line(text: string): void;
  // Human-only aligned table, fitted to the terminal unless --wide.
  table<T>(columns: TableColumn<T>[], rows: T[]): void;
}

export interface CommandContext {
  gateway: AlexaGateway;
  render: Renderer;
}

export function createRenderer(options: {
  json: boolean;
  write: (text: string) => void;
  wide?: boolean;
  width?: number | undefined;
  color?: boolean;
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
    table(columns, rows) {
      if (json) return;
      write(
        formatTable(columns, rows, {
          width: options.width,
          wide: options.wide,
          color: options.color,
        }) + "\n",
      );
    },
  };
}

// Terminal facts for the real process: width and colour only apply to an interactive stdout, so
// pipes and files get full, plain output.
export function terminalOptions(env: NodeJS.ProcessEnv = process.env): {
  width: number | undefined;
  color: boolean;
} {
  const tty = Boolean(process.stdout.isTTY);
  return {
    width: tty ? process.stdout.columns || undefined : undefined,
    color: tty && !env["NO_COLOR"] && env["TERM"] !== "dumb",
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
