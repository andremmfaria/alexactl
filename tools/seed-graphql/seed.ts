import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Kind, OperationTypeNode, parse, print } from "graphql";
import { dump, load } from "js-yaml";

// Seeds spec/graphql/operations/*.graphql and the operations.yaml records from the committed
// research markdown (plan D3 item 3, decision D-003). The markdown is untrusted data: only
// fenced graphql blocks and one inline code span are read, they are parsed with graphql-js and
// re-printed, and nothing in them is evaluated, interpolated or executed.

export type SeedLabel = "CONFIRMED-static" | "INFERRED";

export interface SeedDoc {
  name: string;
  kind: "query" | "mutation";
  section: string;
  label: SeedLabel;
  variables: string[];
  // Re-printed operation, without the provenance header.
  body: string;
}

export interface ExtractOptions {
  // D3 says the extractor fails when a count differs from the source document (16 in the fences).
  expectedFenced?: number;
}

export const EXPECTED_FENCED = 16;

const FENCE_OPEN = /^```graphql\s*$/;
const FENCE_CLOSE = /^```\s*$/;
const HEADING = /^###\s+(6\.\d)\b/;
const INLINE_AUTOMATIONS = /`(query\s*\{\s*automations\([^`]*)`/;

function toDocs(source: string, section: string, label: SeedLabel, where: string): SeedDoc[] {
  const ast = parse(source);
  const out: SeedDoc[] = [];
  for (const def of ast.definitions) {
    if (def.kind !== Kind.OPERATION_DEFINITION) {
      throw new Error(`${where}: only operation definitions are seeded`);
    }
    const op = def;
    if (op.operation === OperationTypeNode.SUBSCRIPTION)
      throw new Error(`${where}: subscription not seeded`);
    if (!op.name) throw new Error(`${where}: anonymous operation`);
    out.push({
      name: op.name.value,
      kind: op.operation === OperationTypeNode.QUERY ? "query" : "mutation",
      section,
      label,
      variables: (op.variableDefinitions ?? []).map((v) => print(v)),
      body: print(op),
    });
  }
  return out;
}

export function extractSeedDocs(markdown: string, options: ExtractOptions = {}): SeedDoc[] {
  const docs: SeedDoc[] = [];
  let section = "";
  let fence: { section: string; start: number; lines: string[] } | null = null;
  let inlineDone = false;
  const lines = markdown.split(/\r?\n/);
  lines.forEach((line, i) => {
    if (fence) {
      if (FENCE_CLOSE.test(line)) {
        const f = fence;
        fence = null;
        docs.push(
          ...toDocs(f.lines.join("\n"), f.section, "CONFIRMED-static", `fence at line ${f.start}`),
        );
      } else {
        fence.lines.push(line);
      }
      return;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      section = heading[1] ?? "";
      return;
    }
    if (FENCE_OPEN.test(line) && /^6\.[1-5]$/.test(section)) {
      fence = { section, start: i + 1, lines: [] };
      return;
    }
    if (section === "6.6" && !inlineDone) {
      const m = INLINE_AUTOMATIONS.exec(line);
      if (m?.[1]) {
        inlineDone = true;
        // The spec query is anonymous and writes `nextToken` as a bare object field, which is not
        // valid GraphQL. The seed names it after its root field and turns the first bare
        // `nextToken` (the input one) into a nullable String variable.
        let rest = m[1].replace(/^query\s*/, "");
        let vars = "";
        if (/\bnextToken\s*\}/.test(rest)) {
          rest = rest.replace(/\bnextToken\s*\}/, "nextToken: $nextToken }");
          vars = "($nextToken: String) ";
        }
        const source = `query automations${vars ? "" : " "}${vars}${rest}`;
        docs.push(...toDocs(source, "6.6", "INFERRED", `inline query at line ${i + 1}`));
      }
    }
  });
  if (fence) throw new Error("unterminated graphql fence");
  const expected = options.expectedFenced ?? EXPECTED_FENCED;
  const fencedCount = docs.filter((d) => d.section !== "6.6").length;
  if (fencedCount !== expected) {
    throw new Error(`fenced documents: expected ${expected}, found ${fencedCount}`);
  }
  if (!inlineDone) throw new Error("inline automations query of section 6.6 not found");
  const seen = new Set<string>();
  for (const d of docs) {
    const key = d.name.toLowerCase();
    if (seen.has(key)) throw new Error(`duplicate operation name: ${d.name}`);
    seen.add(key);
  }
  return docs;
}

const norm = (s: string): string => s.replace(/\s+/g, " ").trim();

// First signature seen per operation name in the Appendix B table.
export function parseAppendixB(markdown: string): Map<string, string> {
  const out = new Map<string, string>();
  let inAppendix = false;
  for (const line of markdown.split(/\r?\n/)) {
    if (/^##\s+Appendix B\b/.test(line)) {
      inAppendix = true;
      continue;
    }
    if (!inAppendix || !line.startsWith("|")) continue;
    const cells = line.split("|").map((c) => c.trim());
    const kind = cells[1];
    const name = cells[2];
    const vars = cells[4] ?? "";
    if ((kind === "query" || kind === "mutation") && name && !out.has(name)) {
      out.set(name, norm(vars));
    }
  }
  return out;
}

export function renderGraphql(doc: SeedDoc): string {
  const header = [
    `# @provenance spec-${doc.section} ${doc.label}`,
    `# Seeded once from research R-010 section ${doc.section} (minimal selection set). Hand maintained from here on.`,
  ];
  const text = `${header.join("\n")}\n${doc.body}\n`;
  parse(text);
  if (text.split("{").length !== text.split("}").length) {
    throw new Error(`${doc.name}: unbalanced braces`);
  }
  return text;
}

const FAMILY: Record<string, string> = {
  "6.1": "endpoints",
  "6.2": "device-groups",
  "6.3": "endpoint-management",
  "6.4": "endpoint-state",
  "6.5": "endpoint-control",
  "6.6": "automations",
};

const DESTRUCTIVE = /^(delete|forget|deregister)/i;

interface Fact {
  label: string;
  note?: string;
}

export interface SeedRecord {
  id: string;
  family: string;
  kind: "query" | "mutation";
  safety: "read" | "write" | "destructive";
  evidence: { id: string; source: "spec-section"; ref: string }[];
  labels: { existence: Fact; request: Fact; response: Fact; semantics: Fact };
  requiredPaths: string[];
}

export function buildRecord(doc: SeedDoc, appendixB: Map<string, string>): SeedRecord {
  const own = doc.variables.length > 0 ? `(${doc.variables.join(", ")})` : "none";
  const idx = appendixB.get(doc.name);
  let note = `variables: ${own}`;
  if (idx === undefined) {
    note += "; no Appendix B row under this name";
  } else if ((idx === "" ? "none" : idx).replace(/[\s,]/g, "") !== own.replace(/[\s,]/g, "")) {
    note += `; Appendix B first signature: ${idx === "" ? "none" : idx}`;
  }
  return {
    id: doc.name,
    family: FAMILY[doc.section] ?? "graphql",
    kind: doc.kind,
    safety: doc.kind === "query" ? "read" : DESTRUCTIVE.test(doc.name) ? "destructive" : "write",
    evidence: [{ id: `R-010-${doc.section}`, source: "spec-section", ref: `R-010#${doc.section}` }],
    labels: {
      existence: { label: doc.label },
      request: { label: doc.label, note },
      response: { label: "UNKNOWN" },
      semantics: { label: "UNKNOWN" },
    },
    requiredPaths: [],
  };
}

export interface SeedResult {
  written: string[];
  skipped: string[];
  recordsAdded: string[];
  recordsSkipped: string[];
}

const OPS_HEADER_FALLBACK =
  "# One record per operation. Schema: spec/schema/operations.schema.json.\n";

export function seedSpec(
  markdown: string,
  specDir: string,
  options: ExtractOptions = {},
): SeedResult {
  const docs = extractSeedDocs(markdown, options);
  const appendix = parseAppendixB(markdown);
  const outDir = join(specDir, "graphql", "operations");
  mkdirSync(outDir, { recursive: true });
  const result: SeedResult = { written: [], skipped: [], recordsAdded: [], recordsSkipped: [] };

  for (const d of docs) {
    const file = join(outDir, `${d.name}.graphql`);
    if (existsSync(file)) {
      result.skipped.push(`${d.name}.graphql`);
      continue;
    }
    writeFileSync(file, renderGraphql(d), { flag: "wx" });
    result.written.push(`${d.name}.graphql`);
  }

  const opsPath = join(specDir, "operations.yaml");
  const raw = readFileSync(opsPath, "utf8");
  const parsed = load(raw) as { schemaVersion: number; operations: { id: string }[] };
  const have = new Set(parsed.operations.map((o) => o.id));
  const added = docs.filter((d) => !have.has(d.name));
  for (const d of docs) {
    (have.has(d.name) ? result.recordsSkipped : result.recordsAdded).push(d.name);
  }
  if (added.length > 0) {
    const header = raw.split(/\r?\n/).filter((l) => l.startsWith("#"));
    const records = [...parsed.operations, ...added.map((d) => buildRecord(d, appendix))];
    const body = dump(
      { schemaVersion: parsed.schemaVersion, operations: records },
      { lineWidth: -1 },
    );
    const head = header.length > 0 ? `${header.join("\n")}\n` : OPS_HEADER_FALLBACK;
    writeFileSync(opsPath, head + body);
  }
  return result;
}
