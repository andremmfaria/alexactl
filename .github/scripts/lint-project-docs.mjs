// Lints docs/project/ against the project-docs-workflow rules (see references/lint-rules.md).
// Reads only docs/project/ (or LINT_ROOT when set). Prints one line per violation as
// `path:line: rule N: message` and exits 1, or prints `docs lint ok` and exits 0.
// Env: LINT_ROOT overrides the docs/project directory, LINT_TODAY (YYYY-MM-DD) overrides today.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(
  process.env.LINT_ROOT ?? path.join(scriptDir, "..", "..", "docs", "project"),
);

// Handovers renamed from the older per-day files; they predate the template and were committed
// more than once, so only the heading check and the immutability check skip them.
const LEGACY_HANDOVERS = new Set(["2026-12-01-2345.md", "2026-12-02-1659.md"]);
const MAX_TODO_LINES = 150;
const MAX_NOW_ITEMS = 5;
const PROOF_WINDOW_DAYS = 30;
const HARD_WRAP_MIN = 60;
const HARD_WRAP_FILES = new Set(["todo.md", "ledger.md", "decisions.md", "plan.md", "README.md"]);
const EM_DASH = "\u2014";
const EN_DASH = "\u2013";

const violations = [];

function relPath(file) {
  return path.relative(process.cwd(), file) || file;
}

function fail(file, line, rule, message) {
  violations.push({ file: relPath(file), line, rule, message });
}

function read(file) {
  return readFileSync(file, "utf8");
}

function linesOf(text) {
  const lines = text.split("\n");
  if (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines;
}

function listDir(dir) {
  return existsSync(dir) ? readdirSync(dir).sort() : [];
}

function isDir(p) {
  return existsSync(p) && statSync(p).isDirectory();
}

function walkMarkdown(dir, skip) {
  const out = [];
  for (const name of listDir(dir)) {
    const full = path.join(dir, name);
    if (skip(full)) continue;
    if (isDir(full)) out.push(...walkMarkdown(full, skip));
    else if (name.endsWith(".md")) out.push(full);
  }
  return out;
}

// Returns { start, end } line indexes (0-based, end exclusive) of the body of a `## ` section.
function sectionRange(lines, headingRe) {
  let start = -1;
  for (let i = 0; i < lines.length; i += 1) {
    if (start === -1) {
      if (headingRe.test(lines[i])) start = i + 1;
    } else if (/^## /.test(lines[i])) {
      return { start, end: i };
    }
  }
  return start === -1 ? null : { start, end: lines.length };
}

const ITEM_RE = /^- (?:\[[ xX]\] )?/;

function itemLines(lines, range) {
  const items = [];
  for (let i = range.start; i < range.end; i += 1) {
    if (ITEM_RE.test(lines[i])) items.push(i);
  }
  return items;
}

function splitRow(line) {
  return line
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((c) => c.trim());
}

function isTableRow(line) {
  return line.trimStart().startsWith("|");
}

function fenceLines(lines) {
  const inFence = new Array(lines.length).fill(false);
  let open = false;
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s*(```|~~~)/.test(lines[i])) {
      inFence[i] = true;
      open = !open;
    } else {
      inFence[i] = open;
    }
  }
  return inFence;
}

function checkSequential(kind, entries, rule) {
  // entries: [{ n, file, line }]
  const seen = new Map();
  for (const e of entries) {
    if (seen.has(e.n)) {
      fail(
        e.file,
        e.line,
        rule,
        `duplicate ${kind}-${String(e.n).padStart(3, "0")} (also at ${relPath(seen.get(e.n).file)}:${seen.get(e.n).line})`,
      );
    } else {
      seen.set(e.n, e);
    }
  }
  const max = Math.max(0, ...seen.keys());
  for (let n = 1; n <= max; n += 1) {
    if (!seen.has(n)) {
      const anchor = entries[0];
      fail(
        anchor.file,
        anchor.line,
        rule,
        `${kind} ids not sequential: ${kind}-${String(n).padStart(3, "0")} is missing`,
      );
    }
  }
}

// ---------- gather plan task ids ----------
const planDirs = listDir(path.join(ROOT, "plans")).filter((n) =>
  isDir(path.join(ROOT, "plans", n)),
);
const PLAN_TASK_RE = /^P-\d{3}-T\d+(?:\.\d+)?$/;
const planTaskOwners = new Map(); // id -> Set of plan dir names
for (const planDir of planDirs) {
  for (const name of ["remaining-tasks.md", "implementation.md"]) {
    const file = path.join(ROOT, "plans", planDir, name);
    if (!existsSync(file)) continue;
    const seenInFile = new Set();
    linesOf(read(file)).forEach((line, idx) => {
      if (!isTableRow(line)) return;
      const first = splitRow(line)[0];
      if (!PLAN_TASK_RE.test(first)) return;
      if (!planTaskOwners.has(first)) planTaskOwners.set(first, new Set());
      planTaskOwners.get(first).add(planDir);
      if (seenInFile.has(first)) fail(file, idx + 1, 2, `${first} defined twice in this file`);
      seenInFile.add(first);
      if (!planDir.startsWith(first.slice(0, 5))) {
        fail(file, idx + 1, 2, `${first} does not belong to plan folder ${planDir}`);
      }
    });
  }
}
for (const [id, owners] of planTaskOwners) {
  if (owners.size > 1) {
    fail(
      path.join(ROOT, "plans"),
      0,
      2,
      `${id} is defined in more than one plan: ${[...owners].join(", ")}`,
    );
  }
}

const incidentIds = new Set(
  listDir(path.join(ROOT, "incidents"))
    .map((n) => n.match(/^(I-\d{3})-.+\.md$/))
    .filter(Boolean)
    .map((m) => m[1]),
);

// ---------- todo.md: rules 1 to 4 and Q ids ----------
const todoFile = path.join(ROOT, "todo.md");
const qIds = [];
if (existsSync(todoFile)) {
  const lines = linesOf(read(todoFile));

  // Rule 1
  lines.forEach((line, idx) => {
    if (/\[[xX]\]/.test(line))
      fail(todoFile, idx + 1, 1, "ticked item `[x]` (done work does not belong in todo.md)");
    if (/\b[0-9a-fA-F]{40}\b/.test(line)) fail(todoFile, idx + 1, 1, "40 character hex sha");
    const word = line.match(/\b(SUPERSEDED|STALE)\b/);
    if (word) fail(todoFile, idx + 1, 1, `forbidden word ${word[1]}`);
  });
  if (lines.length > MAX_TODO_LINES) {
    fail(todoFile, lines.length, 1, `${lines.length} lines, maximum is ${MAX_TODO_LINES}`);
  }

  // Q definitions: list items in Waiting on owner
  const waiting = sectionRange(lines, /^## Waiting on owner\b/);
  const qDefined = new Set();
  if (waiting) {
    for (const i of itemLines(lines, waiting)) {
      const m = lines[i].replace(ITEM_RE, "").match(/^(Q-(\d{3}))(?![\w.-])/);
      if (m) {
        qDefined.add(m[1]);
        qIds.push({ n: Number(m[2]), file: todoFile, line: i + 1 });
      }
    }
  }

  // Rule 2: only IDs at the start of a list item are checked
  lines.forEach((line, idx) => {
    if (!ITEM_RE.test(line)) return;
    const text = line.replace(ITEM_RE, "");
    const m = text.match(/^(P-\d{3}-T\d+(?:\.\d+)?|I-\d{3}|Q-\d{3})(?![\w.-])/);
    if (!m) {
      fail(todoFile, idx + 1, 2, "item has no ID at its start");
      return;
    }
    const id = m[1];
    if (id.startsWith("P-") && !planTaskOwners.has(id)) {
      fail(
        todoFile,
        idx + 1,
        2,
        `${id} not found in any plan remaining-tasks.md or implementation.md`,
      );
    } else if (id.startsWith("I-") && !incidentIds.has(id)) {
      fail(todoFile, idx + 1, 2, `${id} has no file incidents/${id}-*.md`);
    } else if (id.startsWith("Q-") && !qDefined.has(id)) {
      fail(todoFile, idx + 1, 2, `${id} is not defined in the Waiting on owner section`);
    }
  });

  // Rule 3
  const now = sectionRange(lines, /^## Now\b/);
  if (!now) {
    fail(todoFile, 1, 3, "no `## Now` section");
  } else {
    const count = itemLines(lines, now).length;
    if (count > MAX_NOW_ITEMS)
      fail(todoFile, now.start, 3, `Now has ${count} items, maximum is ${MAX_NOW_ITEMS}`);
  }

  // Rule 4
  const parked = sectionRange(lines, /^## Parked\b/);
  if (parked) {
    for (const i of itemLines(lines, parked)) {
      if (!lines[i].includes("Revive when:"))
        fail(todoFile, i + 1, 4, "Parked item has no `Revive when:` clause");
    }
  }
} else {
  fail(todoFile, 0, 1, "todo.md is missing");
}

// ---------- handovers: rules 5 and 6 ----------
const handoverDir = path.join(ROOT, "handovers");
const templateFile = path.join(ROOT, "templates", "handover.md");
const templateHeadings = existsSync(templateFile)
  ? linesOf(read(templateFile))
      .filter((l) => l.startsWith("## "))
      .map((l) => l.trim())
  : [];
if (!existsSync(templateFile))
  fail(templateFile, 0, 5, "templates/handover.md is missing, cannot check headings");

const indexFile = path.join(handoverDir, "INDEX.md");
const indexText = existsSync(indexFile) ? read(indexFile) : "";
if (isDir(handoverDir) && !existsSync(indexFile)) fail(indexFile, 0, 5, "INDEX.md is missing");

const HANDOVER_NAME_RE = /^\d{4}-\d{2}-\d{2}-\d{4}\.md$/;
for (const name of listDir(handoverDir)) {
  if (name === "INDEX.md" || !name.endsWith(".md")) continue;
  const file = path.join(handoverDir, name);
  if (!HANDOVER_NAME_RE.test(name)) {
    fail(file, 0, 5, "filename does not match YYYY-MM-DD-HHMM.md");
    continue;
  }
  const stem = name.slice(0, -3);
  if (!indexText.includes(`[${stem}]`) && !indexText.includes(name)) {
    fail(file, 0, 5, "no line in handovers/INDEX.md");
  }
  if (!LEGACY_HANDOVERS.has(name)) {
    const have = new Set(linesOf(read(file)).map((l) => l.trim()));
    for (const heading of templateHeadings) {
      if (!have.has(heading)) fail(file, 0, 5, `missing template heading "${heading}"`);
    }

    // Rule 6: skip silently when git cannot answer (not a repo, file not committed yet)
    let commits;
    try {
      const out = execFileSync("git", ["log", "--format=%H", "--", name], {
        cwd: handoverDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      });
      commits = out.split("\n").filter(Boolean).length;
    } catch {
      commits = 0;
    }
    if (commits > 1)
      fail(file, 0, 6, `modified after creation: ${commits} commits touch this handover`);
  }
}

// ---------- plans: rule 7 ----------
for (const planDir of planDirs) {
  const file = path.join(ROOT, "plans", planDir, "plan.md");
  if (!existsSync(file)) {
    fail(path.join(ROOT, "plans", planDir), 0, 7, "plan.md is missing");
    continue;
  }
  const lines = linesOf(read(file));
  if (!lines.some((l) => /^## Monitoring\s*$/.test(l)))
    fail(file, 0, 7, "no `## Monitoring` section");
  if (lines.some((l) => /^Status:\s*done\b/i.test(l))) {
    const acc = sectionRange(lines, /^## Acceptance\s*$/);
    if (acc) {
      for (let i = acc.start; i < acc.end; i += 1) {
        if (/^- \[ \]/.test(lines[i]))
          fail(file, i + 1, 7, "plan is done but an Acceptance line is not ticked");
      }
    }
  }
}

// ---------- ledger: rule 8 ----------
const ledgerFile = path.join(ROOT, "ledger.md");
if (existsSync(ledgerFile)) {
  const today = process.env.LINT_TODAY ?? new Date().toISOString().slice(0, 10);
  const todayMs = Date.parse(`${today}T00:00:00Z`);
  const lines = linesOf(read(ledgerFile));
  let cols = null;
  lines.forEach((line, idx) => {
    if (!isTableRow(line)) {
      cols = null;
      return;
    }
    const cells = splitRow(line);
    if (cols === null) {
      const lower = cells.map((c) => c.toLowerCase());
      if (lower.includes("state") && lower.includes("last proven")) {
        cols = {
          state: lower.indexOf("state"),
          date: lower.indexOf("last proven"),
          evidence: lower.indexOf("evidence"),
        };
      } else {
        cols = false;
      }
      return;
    }
    if (cols === false || /^:?-{3,}/.test(cells[0])) return;
    if ((cells[cols.state] ?? "").toLowerCase() !== "proven live") return;
    const date = cells[cols.date] ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) {
      fail(
        ledgerFile,
        idx + 1,
        8,
        `proven live row has no valid date (YYYY-MM-DD) in Last proven: "${date}"`,
      );
    } else {
      const age = Math.floor((todayMs - Date.parse(`${date}T00:00:00Z`)) / 86400000);
      if (age > PROOF_WINDOW_DAYS)
        fail(
          ledgerFile,
          idx + 1,
          8,
          `proof date ${date} is ${age} days old, window is ${PROOF_WINDOW_DAYS}`,
        );
    }
    if (cols.evidence === -1 || !(cells[cols.evidence] ?? "").trim()) {
      fail(ledgerFile, idx + 1, 8, "proven live row has an empty Evidence cell");
    }
  });
} else {
  fail(ledgerFile, 0, 8, "ledger.md is missing");
}

// ---------- ids: rule 9 ----------
const decisionsFile = path.join(ROOT, "decisions.md");
if (existsSync(decisionsFile)) {
  const entries = [];
  linesOf(read(decisionsFile)).forEach((line, idx) => {
    const m = line.match(/^## D-(\d{3})\b/);
    if (m) entries.push({ n: Number(m[1]), file: decisionsFile, line: idx + 1 });
  });
  if (entries.length) checkSequential("D", entries, 9);
}
const prefixEntries = (dir, re, kind, onlyDirs) => {
  const entries = [];
  for (const name of listDir(dir)) {
    if (onlyDirs && !isDir(path.join(dir, name))) continue;
    const m = name.match(re);
    if (m) entries.push({ n: Number(m[1]), file: path.join(dir, name), line: 0 });
  }
  if (entries.length) checkSequential(kind, entries, 9);
};
prefixEntries(path.join(ROOT, "research"), /^R-(\d{3})-/, "R", false);
prefixEntries(path.join(ROOT, "incidents"), /^I-(\d{3})-/, "I", false);
prefixEntries(path.join(ROOT, "plans"), /^P-(\d{3})-/, "P", true);
{
  // Q ids may have gaps (answered ones are removed) but must be unique.
  const seen = new Map();
  for (const e of qIds) {
    if (seen.has(e.n))
      fail(
        e.file,
        e.line,
        9,
        `duplicate Q-${String(e.n).padStart(3, "0")} (also at line ${seen.get(e.n)})`,
      );
    else seen.set(e.n, e.line);
  }
}

// ---------- dashes and hard wraps: rule 10 ----------
const skipFor10 = (full) => {
  const rel = path.relative(ROOT, full).split(path.sep).join("/");
  return (
    rel === "archive" ||
    rel.startsWith("archive/") ||
    rel === "handovers" ||
    rel.startsWith("handovers/") ||
    rel === "plans/P-001-alexa-client/implementation.md" ||
    rel.split("/").includes("review-notes")
  );
};
for (const file of walkMarkdown(ROOT, skipFor10)) {
  const lines = linesOf(read(file));
  lines.forEach((line, idx) => {
    if (line.includes(EM_DASH) || line.includes(EN_DASH)) {
      fail(file, idx + 1, 10, "em or en dash");
    }
  });
  const base = path.basename(file);
  if (!HARD_WRAP_FILES.has(base)) continue;
  if (base === "plan.md" && path.basename(path.dirname(path.dirname(file))) !== "plans") continue;
  const inFence = fenceLines(lines);
  for (let i = 0; i < lines.length - 1; i += 1) {
    const line = lines[i];
    if (inFence[i] || inFence[i + 1]) continue;
    if (line.trim() === "" || line.length >= HARD_WRAP_MIN) continue;
    if (isTableRow(line) || /^\s*(?:[-*+]|\d+[.)])\s/.test(line) || /^#/.test(line)) continue;
    if (/^[a-z]/.test(lines[i + 1]))
      fail(file, i + 1, 10, "hard wrapped paragraph (short line followed by a lowercase line)");
  }
}

// ---------- report ----------
if (violations.length === 0) {
  process.stdout.write("docs lint ok\n");
  process.exit(0);
}
violations.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line || a.rule - b.rule);
process.stdout.write(
  violations.map((v) => `${v.file}:${v.line}: rule ${v.rule}: ${v.message}`).join("\n") + "\n",
);
process.exit(1);
