import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { PATTERNS, type Kind } from "./patterns.ts";

export interface Finding {
  path: string;
  line: number;
  kind: Kind;
  match: string;
}

export interface AllowEntry {
  path: string;
  kind: Kind;
  // Exact matched text. An entry needs a value, a count, or both, so no entry is an open ended
  // file and kind exemption.
  value?: string;
  // Maximum number of hits the entry may suppress; a hit beyond it is reported.
  count?: number;
  reason: string;
}

export const SCOPE: readonly string[] = [
  "lib/alexa-client/spec",
  "lib/alexa-client/fixtures",
  "lib/alexa-client/src",
  "tests/support/fixtures",
  "docs",
];

const SKIP_DIRS = new Set(["node_modules", "dist", ".git"]);

export function scanText(text: string, path: string): Finding[] {
  const findings: Finding[] = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((content, index) => {
    for (const pattern of PATTERNS) {
      for (const m of content.matchAll(pattern.regex)) {
        if (pattern.isPlaceholder?.(m[0])) continue;
        findings.push({ path, line: index + 1, kind: pattern.kind, match: m[0] });
      }
    }
  });
  return findings;
}

// Reports show at most the first six characters so a report never reproduces an identifier.
export function shorten(match: string): string {
  return match.length <= 6 ? match : `${match.slice(0, 6)}...`;
}

function listFiles(dir: string, out: string[]): void {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries.sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    const stat = statSync(full);
    if (stat.isDirectory()) listFiles(full, out);
    else if (stat.isFile()) out.push(full);
  }
}

export function validateAllowlist(entries: unknown): AllowEntry[] {
  if (!Array.isArray(entries)) throw new Error("allowlist must be a JSON array");
  return entries.map((e, i) => {
    const entry = e as Partial<AllowEntry>;
    if (!entry.path || !entry.kind) throw new Error(`allowlist entry ${i} needs path and kind`);
    if (!entry.reason || entry.reason.trim().length < 10) {
      throw new Error(`allowlist entry ${i} (${entry.path}) needs a real reason`);
    }
    if (entry.path.includes("*")) throw new Error(`allowlist entry ${i} must name one file`);
    if (entry.count !== undefined && (!Number.isInteger(entry.count) || entry.count < 1)) {
      throw new Error(`allowlist entry ${i} (${entry.path}) count must be a positive integer`);
    }
    if (entry.value === undefined && entry.count === undefined) {
      throw new Error(`allowlist entry ${i} (${entry.path}) needs a value or a count`);
    }
    return entry as AllowEntry;
  });
}

export interface ScanResult {
  hits: Finding[];
  suppressed: number;
  unusedAllow: AllowEntry[];
  filesScanned: number;
}

export function scanTree(
  root: string,
  allow: AllowEntry[],
  scope: readonly string[] = SCOPE,
): ScanResult {
  const files: string[] = [];
  for (const dir of scope) listFiles(join(root, dir), files);
  const used = new Map<AllowEntry, number>();
  const hits: Finding[] = [];
  let suppressed = 0;
  let filesScanned = 0;
  for (const file of files) {
    const buf = readFileSync(file);
    if (buf.includes(0)) continue;
    filesScanned += 1;
    const rel = relative(root, file).split(sep).join("/");
    for (const f of scanText(buf.toString("utf8"), rel)) {
      const entry = allow.find(
        (a) =>
          a.path === f.path &&
          a.kind === f.kind &&
          (a.value === undefined || a.value === f.match) &&
          (a.count === undefined || (used.get(a) ?? 0) < a.count),
      );
      if (entry) {
        used.set(entry, (used.get(entry) ?? 0) + 1);
        suppressed += 1;
      } else {
        hits.push(f);
      }
    }
  }
  return { hits, suppressed, unusedAllow: allow.filter((a) => !used.has(a)), filesScanned };
}
