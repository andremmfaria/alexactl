import { createHash } from "node:crypto";

// Extractor for the call-site descriptor table (R-011 Appendix A), plan P-001 T2.2, D3 item 1.
// The input is untrusted text: it is only matched against a fixed grammar, never evaluated or
// interpolated, and any line outside the grammar throws (no silent skips).

export const EXPECTED_ROWS = 615;

// Alexactl families (plan D2). Matched against the first path segment after `api`. T2.4 moves this
// to scope.yaml once the owner approved list is filled in there.
export const SCOPED_FAMILIES: readonly string[] = [
  "devices",
  "behaviors",
  "routines",
  "phoenix",
  "np",
  "notifications",
  "dnd",
  "household",
  "namedLists",
  "todos",
  "activities",
  "cards",
  "bootstrap",
  "smarthome",
];

export type Verb = "GET" | "POST" | "PUT" | "DELETE";

// verb, uri (may be empty), label, function id. The uri charset is closed on purpose.
const ROW = /^- (GET|POST|PUT|DELETE) ([A-Za-z0-9/_\-{}?=&;.%]*) ([A-Za-z][A-Za-z0-9_]*) #(\d+)$/;
const HEADING = /^## Appendix A\. Descriptor table \(all (\d+) entries\)$/;

export interface RawRow {
  index: number; // 1-based position in the table
  verb: Verb;
  uri: string;
  label: string;
  fn: string;
}

export interface Operation {
  operationId: string;
  method: Verb;
  pathTemplate: string;
  queryParams: string[];
  family: string;
  labels: string[];
  evidence: { source: "R-011-appendix-a"; fn: string; rows: number[] };
  notes: string[];
}

export interface Rejected {
  row: number;
  label: string;
  fn: string;
  reason: string;
}

export interface CallsiteResult {
  rows: number;
  verbCounts: Record<string, number>;
  emitted: Operation[];
  collapsed: number;
  rejected: Rejected[];
}

export function parseAppendixA(markdown: string): RawRow[] {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => HEADING.test(l));
  if (start < 0) throw new Error("callsites: Appendix A heading not found");
  const rows: RawRow[] = [];
  for (let i = start + 1; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.startsWith("#")) throw new Error(`callsites: unexpected heading after Appendix A`);
    if (line.trim() === "" || line.startsWith("Format:")) continue;
    const m = ROW.exec(line);
    if (!m) throw new Error(`callsites: unknown row shape at line ${i + 1}`);
    rows.push({
      index: rows.length + 1,
      verb: m[1] as Verb,
      uri: m[2] ?? "",
      label: m[3] ?? "",
      fn: m[4] ?? "",
    });
  }
  return rows;
}

interface Normalized {
  pathTemplate: string;
  queryParams: string[];
  family: string;
  notes: string[];
}

// Rules: a missing leading slash is added (note); `;` joiners become `&` (note); the query string
// moves into declared parameters, empty segments (a trailing joiner) are dropped.
function normalize(uri: string): Normalized {
  const notes: string[] = [];
  const q = uri.indexOf("?");
  let path = q < 0 ? uri : uri.slice(0, q);
  const query = q < 0 ? "" : uri.slice(q + 1);
  if (!path.startsWith("/")) {
    path = `/${path}`;
    notes.push("leading-slash-added");
  }
  if (query.includes(";")) notes.push("semicolon-joiner-rewritten");
  const queryParams = query
    .split(/[;&]/)
    .filter((s) => s !== "")
    .map((s) => {
      const name = /^([A-Za-z0-9_\-.]+)=(\{[A-Za-z0-9_]+\}|[A-Za-z0-9_]+)$/.exec(s);
      if (!name?.[1]) throw new Error("callsites: unknown query parameter shape");
      if (!name[2]?.startsWith("{") && !notes.includes("query-literal"))
        notes.push("query-literal");
      return name[1];
    });
  const seg = path.split("/").filter((s) => s !== "");
  const family = seg[0] === "api" ? (seg[1] ?? "") : (seg[0] ?? "");
  if (family === "" || family.startsWith("{")) throw new Error("callsites: path without a family");
  return { pathTemplate: path, queryParams, family, notes };
}

export function extractCallsites(
  markdown: string,
  opts: { expectedRows?: number } = {},
): CallsiteResult {
  const expected = opts.expectedRows ?? EXPECTED_ROWS;
  const rows = parseAppendixA(markdown);
  if (rows.length !== expected) {
    throw new Error(`callsites: expected ${expected} rows, found ${rows.length}`);
  }
  const verbCounts: Record<string, number> = {};
  for (const r of rows) verbCounts[r.verb] = (verbCounts[r.verb] ?? 0) + 1;

  const rejected: Rejected[] = [];
  const kept = new Map<string, Operation>(); // key: verb + uri (exact repeat collapses)
  let collapsed = 0;
  for (const r of rows) {
    if (r.uri === "") {
      rejected.push({ row: r.index, label: r.label, fn: r.fn, reason: "empty-uri" });
      continue;
    }
    const key = `${r.verb} ${r.uri}`;
    const prior = kept.get(key);
    if (prior) {
      collapsed++;
      prior.evidence.rows.push(r.index);
      if (!prior.labels.includes(r.label)) prior.labels.push(r.label);
      continue;
    }
    const n = normalize(r.uri);
    kept.set(key, {
      operationId: r.label,
      method: r.verb,
      pathTemplate: n.pathTemplate,
      queryParams: n.queryParams,
      family: n.family,
      labels: [r.label],
      evidence: { source: "R-011-appendix-a", fn: r.fn, rows: [r.index] },
      notes: n.notes,
    });
  }

  // Non-unique labels get the verb and a 1-based ordinal in table order, for every holder.
  const ops = [...kept.values()];
  const perLabel = new Map<string, Operation[]>();
  for (const op of ops) perLabel.set(op.operationId, [...(perLabel.get(op.operationId) ?? []), op]);
  for (const group of perLabel.values()) {
    if (group.length < 2) continue;
    group.forEach((op, i) => {
      op.operationId = `${op.operationId}_${op.method.toLowerCase()}${i + 1}`;
      op.notes.push("label-suffixed");
    });
  }
  const ids = new Set(ops.map((o) => o.operationId));
  if (ids.size !== ops.length) throw new Error("callsites: operationIds are not unique");
  if (ops.length + collapsed + rejected.length !== rows.length) {
    throw new Error("callsites: rows != emitted + collapsed + rejected");
  }
  return { rows: rows.length, verbCounts, emitted: ops, collapsed, rejected };
}

export const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");

const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;

export interface CallsiteOutputs {
  committed: string; // callsites.json: counts, hash, scoped families only
  rejected: string; // rejected.json
  local: string; // gitignored: every emitted operation
}

export function renderCallsites(res: CallsiteResult): CallsiteOutputs {
  const scoped = res.emitted.filter((o) => SCOPED_FAMILIES.includes(o.family));
  const localText = json(res.emitted);
  return {
    committed: json({
      schemaVersion: 1,
      source: "R-011 Appendix A",
      counts: {
        rows: res.rows,
        emitted: res.emitted.length,
        collapsed: res.collapsed,
        rejected: res.rejected.length,
        scoped: scoped.length,
        outOfScope: res.emitted.length - scoped.length,
        verbs: Object.fromEntries(Object.entries(res.verbCounts).sort()),
      },
      emittedSha256: sha256(localText),
      scopedFamilies: [...SCOPED_FAMILIES],
      operations: scoped,
    }),
    rejected: json({ schemaVersion: 1, rejected: res.rejected }),
    local: localText,
  };
}
