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
  // Optional exact matched text; without it the entry covers every hit of that kind in the file.
  value?: string;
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
  const used = new Set<AllowEntry>();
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
          a.path === f.path && a.kind === f.kind && (a.value === undefined || a.value === f.match),
      );
      if (entry) {
        used.add(entry);
        suppressed += 1;
      } else {
        hits.push(f);
      }
    }
  }
  return { hits, suppressed, unusedAllow: allow.filter((a) => !used.has(a)), filesScanned };
}
