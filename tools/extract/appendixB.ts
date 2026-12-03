import { sha256 } from "./callsites.ts";

// Extractor for the GraphQL operation index (R-010 Appendix B), plan P-001 T2.2, D3 item 2.
// Only the name table is read. D-003: the full name table stays out of git, so the committed
// output holds counts and a hash, and the full list goes to a gitignored path.

export const EXPECTED_NAMES = 357;

const HEADING = /^## Appendix B\. GraphQL operation index \((\d+) unique names\)$/;
const HEADER = "| kind | operationName | root fields | variables | n |";
const KINDS = ["query", "mutation", "subscription"] as const;

export interface GraphqlName {
  kind: string;
  name: string;
  rootFields: string;
  variables: string;
  variants: number;
}

export function parseAppendixB(markdown: string): GraphqlName[] {
  const lines = markdown.split("\n");
  const start = lines.findIndex((l) => HEADING.test(l));
  if (start < 0) throw new Error("appendixB: heading not found");
  const head = lines.findIndex((l, i) => i > start && l.startsWith("|"));
  if (head < 0 || lines[head] !== HEADER) throw new Error("appendixB: table header not found");
  if (lines[head + 1] !== "|---|---|---|---|---|") throw new Error("appendixB: bad separator");
  const out: GraphqlName[] = [];
  for (let i = head + 2; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (line.trim() === "") break;
    if (!line.startsWith("|") || !line.endsWith("|")) {
      throw new Error(`appendixB: unknown row shape at line ${i + 1}`);
    }
    const cells = line.slice(1, -1).split("|");
    if (cells.length !== 5) throw new Error(`appendixB: unknown row shape at line ${i + 1}`);
    const [kind, name, root, vars, n] = cells.map((c) => c.trim()) as [
      string,
      string,
      string,
      string,
      string,
    ];
    if (!(KINDS as readonly string[]).includes(kind) || !/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) {
      throw new Error(`appendixB: unknown row shape at line ${i + 1}`);
    }
    if (!/^\d+$/.test(n)) throw new Error(`appendixB: unknown row shape at line ${i + 1}`);
    out.push({ kind, name, rootFields: root, variables: vars, variants: Number(n) });
  }
  return out;
}

export interface AppendixBResult {
  names: GraphqlName[];
}

export function extractAppendixB(
  markdown: string,
  opts: { expectedNames?: number } = {},
): AppendixBResult {
  const expected = opts.expectedNames ?? EXPECTED_NAMES;
  const heading = HEADING.exec(markdown.split("\n").find((l) => HEADING.test(l)) ?? "");
  const names = parseAppendixB(markdown);
  if (names.length !== expected) {
    throw new Error(`appendixB: expected ${expected} names, found ${names.length}`);
  }
  if (heading?.[1] !== String(expected)) throw new Error("appendixB: heading count mismatch");
  if (new Set(names.map((n) => n.name)).size !== names.length) {
    throw new Error("appendixB: operation names are not unique");
  }
  return { names };
}

const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;
const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export interface AppendixBOutputs {
  committed: string;
  local: string;
}

// `scoped` is the owner approved subset (scope.yaml graphqlOperations); empty today, so the
// committed file carries counts and the sorted name hash only.
export function renderAppendixB(res: AppendixBResult, scoped: readonly string[]): AppendixBOutputs {
  const sorted = res.names.map((n) => n.name).sort(cmp);
  const kinds: Record<string, number> = {};
  for (const n of res.names) kinds[n.kind] = (kinds[n.kind] ?? 0) + 1;
  const scopedSet = new Set(scoped);
  const kept = res.names.filter((n) => scopedSet.has(n.name));
  if (kept.length !== scopedSet.size) throw new Error("appendixB: scoped name not in the index");
  return {
    committed: json({
      schemaVersion: 1,
      source: "R-010 Appendix B",
      counts: {
        names: res.names.length,
        scoped: kept.length,
        excluded: res.names.length - kept.length,
        kinds: Object.fromEntries(Object.entries(kinds).sort(([a], [b]) => cmp(a, b))),
      },
      sortedNamesSha256: sha256(sorted.join("\n")),
      operations: kept.map((n) => ({ ...n })).sort((a, b) => cmp(a.name, b.name)),
    }),
    local: json([...res.names].sort((a, b) => cmp(a.name, b.name))),
  };
}
