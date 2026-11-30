import { deviceTypeLabel } from "./appDevices.js";
import { UsageError } from "../utils/errors.js";
import type { Device, Group } from "../utils/types.js";

// Filter expressions for the list commands. Grammar (also in docs/usage.md):
//   expression = and-group { "|" and-group }      "|" is OR
//   and-group  = term { "&" term }                "&" is AND and binds tighter than "|"
//   term       = field ":" value | field ":{" regex "}" | bare
// A value is a case-insensitive substring. A braced value is a case-insensitive regular
// expression (one pair of matching quotes inside the braces is stripped). A bare term matches id,
// name, type, manufacturer and model: a regex when it has regex metacharacters, else a substring.

export const FILTER_FIELDS = [
  "id",
  "name",
  "type",
  "status",
  "room",
  "manufacturer",
  "model",
  "kind",
  "group",
] as const;
export type FilterField = (typeof FILTER_FIELDS)[number];

// What a filter sees of one listed item. A field that does not apply to the item is absent and
// never matches. `group` holds every name and id of the groups the item belongs to.
export type FilterRecord = Partial<Record<FilterField, string | string[] | undefined>>;

const BARE_FIELDS: readonly FilterField[] = ["id", "name", "type", "manufacturer", "model"];

// Guards against catastrophic patterns: the expression and each pattern are length capped, the
// number of terms is capped, nested quantifiers and backreferences are refused, user supplied
// flags do not exist, and matched text is capped.
export const MAX_EXPRESSION_LENGTH = 1000;
export const MAX_PATTERN_LENGTH = 200;
export const MAX_TERMS = 32;
const MAX_MATCHED_TEXT = 1000;

const REGEX_META = /[\\^$.*+?()[\]{}]/;
// A quantified group that itself holds a quantifier, such as (a+)+ or (.*)* or (a|b*){2,}.
const NESTED_QUANTIFIER = /\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d)/;
const BACKREFERENCE = /\\[1-9]|\\k</;

export interface CompiledFilter {
  matches(record: FilterRecord): boolean;
  // Every field the expression looks at, so a command can skip a read the filter does not need.
  fields: ReadonlySet<FilterField>;
}

type Matcher = (text: string) => boolean;
interface Term {
  fields: readonly FilterField[];
  test: Matcher;
}

function usage(message: string): UsageError {
  return new UsageError(`Invalid --filter: ${message}`);
}

function stripQuotes(text: string): string {
  const first = text[0];
  return text.length >= 2 && (first === "'" || first === '"') && text.endsWith(first)
    ? text.slice(1, -1)
    : text;
}

function regexMatcher(pattern: string, term: string): Matcher {
  if (pattern.length === 0) throw usage(`empty regular expression in "${term}".`);
  if (pattern.length > MAX_PATTERN_LENGTH) {
    throw usage(`a regular expression is longer than ${MAX_PATTERN_LENGTH} characters.`);
  }
  if (NESTED_QUANTIFIER.test(pattern) || BACKREFERENCE.test(pattern)) {
    throw usage(
      `the regular expression "${pattern}" is refused (nested quantifier or backreference).`,
    );
  }
  let re: RegExp;
  try {
    re = new RegExp(pattern, "i");
  } catch (err) {
    throw usage(
      `"${pattern}" is not a valid regular expression (${err instanceof Error ? err.message : String(err)}).`,
    );
  }
  return (text) => re.test(text);
}

function substringMatcher(needle: string): Matcher {
  const lower = needle.toLowerCase();
  return (text) => text.toLowerCase().includes(lower);
}

// Splits on "|" and "&" outside braces, so a regex may hold both (for example {^(a|b)$}).
function splitOutsideBraces(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (ch === "\\") {
      current += ch + (text[i + 1] ?? "");
      i += 1;
      continue;
    }
    if (ch === "{") depth += 1;
    if (ch === "}") {
      depth -= 1;
      if (depth < 0) throw usage('unbalanced "}".');
    }
    if (ch === separator && depth === 0) {
      parts.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  if (depth !== 0) throw usage('unbalanced "{".');
  parts.push(current);
  return parts;
}

function parseTerm(raw: string): Term {
  const text = raw.trim();
  if (text === "") throw usage("empty term (check for a stray | or &).");
  const named = /^([A-Za-z]+):([\s\S]*)$/.exec(text);
  if (named) {
    const field = named[1]!.toLowerCase();
    const value = named[2]!.trim();
    if (!(FILTER_FIELDS as readonly string[]).includes(field)) {
      throw usage(
        `unknown field "${named[1]}". Fields: ${FILTER_FIELDS.join(", ")}. ` +
          "To match text that contains a colon, put it in braces, for example {a:b}.",
      );
    }
    if (value === "") throw usage(`field "${field}" has no value.`);
    const fields = [field as FilterField];
    if (value.startsWith("{")) {
      if (!value.endsWith("}")) throw usage(`"${text}": a {regex} value must end with "}".`);
      return { fields, test: regexMatcher(stripQuotes(value.slice(1, -1).trim()), text) };
    }
    return { fields, test: substringMatcher(value) };
  }
  if (text.startsWith("{") && text.endsWith("}")) {
    return { fields: BARE_FIELDS, test: regexMatcher(stripQuotes(text.slice(1, -1).trim()), text) };
  }
  return {
    fields: BARE_FIELDS,
    test: REGEX_META.test(text) ? regexMatcher(text, text) : substringMatcher(text),
  };
}

function termMatches(term: Term, record: FilterRecord): boolean {
  return term.fields.some((field) => {
    const value = record[field];
    if (value === undefined) return false;
    const values = Array.isArray(value) ? value : [value];
    return values.some((v) => term.test(v.slice(0, MAX_MATCHED_TEXT)));
  });
}

// Parses once, throws UsageError (exit 64) on any problem, never a stack trace.
export function compileFilter(expression: string): CompiledFilter {
  if (expression.length > MAX_EXPRESSION_LENGTH) {
    throw usage(`the expression is longer than ${MAX_EXPRESSION_LENGTH} characters.`);
  }
  if (expression.trim() === "") throw usage("the expression is empty.");
  const groups = splitOutsideBraces(expression, "|").map((orPart) =>
    splitOutsideBraces(orPart, "&").map(parseTerm),
  );
  const termCount = groups.reduce((sum, g) => sum + g.length, 0);
  if (termCount > MAX_TERMS) throw usage(`more than ${MAX_TERMS} terms.`);
  return {
    matches: (record) => groups.some((all) => all.every((term) => termMatches(term, record))),
    fields: new Set(groups.flatMap((all) => all.flatMap((term) => term.fields))),
  };
}

// Returns the input unchanged (same array) when there is no filter.
export function applyFilter<T>(
  items: T[],
  expression: string | undefined,
  toRecord: (item: T) => FilterRecord,
): T[] {
  if (expression === undefined) return items;
  const filter = compileFilter(expression);
  return items.filter((item) => filter.matches(toRecord(item)));
}

// ---- records for the listed things ----

// Group names and ids that list the device as a member (by endpoint id or applianceId).
export function groupsOfDevice(device: Device, groups: Group[]): Group[] {
  const ids = new Set([device.id, device.smarthome?.applianceId].filter(Boolean));
  return groups.filter((g) => g.memberIds.some((m) => ids.has(m)));
}

export function deviceRecord(device: Device, groups: Group[]): FilterRecord {
  const types = [deviceTypeLabel(device), typeof device.type === "string" ? device.type : undefined]
    .filter((t): t is string => t !== undefined)
    .filter((t, i, all) => all.indexOf(t) === i);
  return {
    id: device.id,
    name: device.name,
    type: types.length > 0 ? types : undefined,
    status: device.reachability,
    room: device.room ?? undefined,
    manufacturer: device.smarthome?.manufacturerName,
    model: device.smarthome?.modelName,
    kind: device.kind,
    group: groupsOfDevice(device, groups).flatMap((g) => (g.name ? [g.name, g.id] : [g.id])),
  };
}

// A group is its own `group`, and has kind "group".
export function groupRecord(group: { id: string; name: string | undefined }): FilterRecord {
  return {
    id: group.id,
    name: group.name,
    kind: "group",
    group: group.name ? [group.name, group.id] : [group.id],
  };
}

export function routineRecord(routine: {
  id: string;
  name: string | null;
  status: string | undefined;
}): FilterRecord {
  return { id: routine.id, name: routine.name ?? undefined, status: routine.status };
}
