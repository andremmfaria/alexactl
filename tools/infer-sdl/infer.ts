import {
  Kind,
  OperationTypeNode,
  buildSchema,
  parse,
  validate,
  type DocumentNode,
  type FragmentDefinitionNode,
  type OperationDefinitionNode,
  type SelectionNode,
  type TypeNode,
  type ValueNode,
} from "graphql";

// SDL reconstruction (plan D4 path 2, decision D-004). Walks the operation documents and builds
// the smallest schema they can be validated against. Nothing here is known from Amazon: every
// leaf is the Unverified scalar, every field is nullable, list shape of output fields is not
// observable from a selection set (so output fields are never lists), and variable types whose
// members or fields are unknown are declared as custom scalars (an empty enum or input object is
// invalid SDL). Every produced type is flagged in inferred-types.json. This tool is a generator
// only: the library runtime never imports graphql.

export const UNVERIFIED = "Unverified";
const BUILTIN_SCALARS = new Set(["String", "Int", "Float", "Boolean", "ID"]);
const MAX_WIDTH = 100;

export interface SourceDoc {
  file: string;
  source: string;
}

export type InferredKind = "object" | "interface" | "union" | "input" | "scalar";

export interface InferredType {
  name: string;
  kind: InferredKind;
  reason: string;
  fields: string[];
  implements: string[];
  members: string[];
  usedBy: string[];
}

export interface InferResult {
  sdl: string;
  inferred: InferredType[];
  json: string;
  operations: number;
  fieldCount: number;
}

interface Ref {
  named: string;
  list: number;
}

interface FieldDef {
  type: Ref;
  args: Map<string, Ref>;
}

interface OutNode {
  name: string;
  root: boolean;
  fromFragment: boolean;
  fields: Map<string, FieldDef>;
  members: Set<string>;
  implementsOf: Set<string>;
  usedBy: Set<string>;
}

interface InNode {
  name: string;
  fields: Map<string, Ref>;
  usedBy: Set<string>;
}

interface Ctx {
  out: Map<string, OutNode>;
  inputs: Map<string, InNode>;
  varTypes: Map<string, Set<string>>;
  fragments: Map<string, FragmentDefinitionNode>;
}

const WEAK: Ref = { named: UNVERIFIED, list: 0 };

const refKey = (r: Ref): string => `${"[".repeat(r.list)}${r.named}${"]".repeat(r.list)}`;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const stripInput = (s: string): string => (s.endsWith("Input") ? s.slice(0, -5) : s);

function mergeRef(a: Ref, b: Ref, where: string): Ref {
  if (refKey(a) === refKey(b)) return a;
  if (a.named === UNVERIFIED) return b;
  if (b.named === UNVERIFIED) return a;
  throw new Error(`conflicting types for ${where}: ${refKey(a)} and ${refKey(b)}`);
}

function outNode(ctx: Ctx, name: string, op: string, fromFragment = false): OutNode {
  let node = ctx.out.get(name);
  if (!node) {
    node = {
      name,
      root: false,
      fromFragment,
      fields: new Map(),
      members: new Set(),
      implementsOf: new Set(),
      usedBy: new Set(),
    };
    ctx.out.set(name, node);
  }
  node.usedBy.add(op);
  return node;
}

function inNode(ctx: Ctx, name: string, op: string): InNode {
  let node = ctx.inputs.get(name);
  if (!node) {
    node = { name, fields: new Map(), usedBy: new Set() };
    ctx.inputs.set(name, node);
  }
  node.usedBy.add(op);
  return node;
}

// Variable and argument types are stripped of non-null at every level: a nullable position
// accepts a non-null variable, so this never rejects a document and the SDL stays all nullable.
function typeRef(ctx: Ctx, node: TypeNode, op: string): Ref {
  let list = 0;
  let cur = node;
  for (;;) {
    if (cur.kind === Kind.NON_NULL_TYPE) cur = cur.type;
    else if (cur.kind === Kind.LIST_TYPE) {
      list += 1;
      cur = cur.type;
    } else break;
  }
  const named = cur.name.value;
  if (!BUILTIN_SCALARS.has(named)) {
    const users = ctx.varTypes.get(named) ?? new Set<string>();
    users.add(op);
    ctx.varTypes.set(named, users);
  }
  return { named, list };
}

function valueRef(
  ctx: Ctx,
  value: ValueNode,
  hint: string,
  vars: Map<string, Ref>,
  op: string,
): Ref {
  switch (value.kind) {
    case Kind.VARIABLE: {
      const ref = vars.get(value.name.value);
      if (!ref) throw new Error(`${op}: variable $${value.name.value} is not declared`);
      return ref;
    }
    case Kind.OBJECT: {
      const node = inNode(ctx, hint, op);
      for (const f of value.fields) {
        const nested = `${stripInput(hint)}${cap(f.name.value)}Input`;
        const ref = valueRef(ctx, f.value, nested, vars, op);
        const prev = node.fields.get(f.name.value);
        node.fields.set(f.name.value, prev ? mergeRef(prev, ref, `${hint}.${f.name.value}`) : ref);
      }
      return { named: hint, list: 0 };
    }
    case Kind.LIST: {
      let acc: Ref | undefined;
      for (const v of value.values) {
        const ref = valueRef(ctx, v, hint, vars, op);
        acc = acc ? mergeRef(acc, ref, `list in ${hint}`) : ref;
      }
      const inner = acc ?? WEAK;
      return { named: inner.named, list: inner.list + 1 };
    }
    default:
      return WEAK;
  }
}

function inputHint(fieldName: string, argName: string): string {
  if (argName === "input") return `${cap(fieldName)}Input`;
  if (argName.endsWith("Input")) return cap(argName);
  // A generic argument name (filter, params) is qualified by its field so unrelated inputs never merge.
  const own = argName.toLowerCase().includes(fieldName.toLowerCase());
  return own ? `${cap(argName)}Input` : `${cap(fieldName)}${cap(argName)}Input`;
}

function walkField(
  ctx: Ctx,
  sel: Extract<SelectionNode, { kind: typeof Kind.FIELD }>,
  parent: OutNode,
  vars: Map<string, Ref>,
  op: string,
  stack: string[],
): void {
  const name = sel.name.value;
  if (name.startsWith("__")) return;
  const where = `${parent.name}.${name}`;
  const def = parent.fields.get(name) ?? { type: WEAK, args: new Map<string, Ref>() };
  for (const arg of sel.arguments ?? []) {
    const ref = valueRef(ctx, arg.value, inputHint(name, arg.name.value), vars, op);
    const prev = def.args.get(arg.name.value);
    def.args.set(arg.name.value, prev ? mergeRef(prev, ref, `${where}(${arg.name.value})`) : ref);
  }
  let ref = WEAK;
  if (sel.selectionSet) {
    const childName = parent.root ? cap(name) : `${parent.name}${cap(name)}`;
    const child = outNode(ctx, childName, op);
    ref = { named: childName, list: 0 };
    walk(ctx, sel.selectionSet.selections, child, vars, op, stack);
  }
  def.type = mergeRef(def.type, ref, where);
  parent.fields.set(name, def);
}

function walkFragment(
  ctx: Ctx,
  condition: string | undefined,
  selections: readonly SelectionNode[],
  parent: OutNode,
  vars: Map<string, Ref>,
  op: string,
  stack: string[],
): void {
  if (!condition || condition === parent.name) {
    walk(ctx, selections, parent, vars, op, stack);
    return;
  }
  const node = outNode(ctx, condition, op, true);
  parent.members.add(condition);
  walk(ctx, selections, node, vars, op, stack);
}

function walk(
  ctx: Ctx,
  selections: readonly SelectionNode[],
  parent: OutNode,
  vars: Map<string, Ref>,
  op: string,
  stack: string[],
): void {
  for (const sel of selections) {
    if (sel.kind === Kind.FIELD) {
      walkField(ctx, sel, parent, vars, op, stack);
    } else if (sel.kind === Kind.INLINE_FRAGMENT) {
      walkFragment(
        ctx,
        sel.typeCondition?.name.value,
        sel.selectionSet.selections,
        parent,
        vars,
        op,
        stack,
      );
    } else {
      const fname = sel.name.value;
      const frag = ctx.fragments.get(fname);
      if (!frag) throw new Error(`${op}: fragment ${fname} is not defined`);
      if (stack.includes(fname)) throw new Error(`${op}: fragment ${fname} is cyclic`);
      walkFragment(
        ctx,
        frag.typeCondition.name.value,
        frag.selectionSet.selections,
        parent,
        vars,
        op,
        [...stack, fname],
      );
    }
  }
}

function opName(def: OperationDefinitionNode, file: string): string {
  return def.name?.value ?? `${file} (anonymous)`;
}

type OutKind = "object" | "interface" | "union";

function outKind(n: OutNode): OutKind {
  if (n.members.size === 0) return "object";
  return n.fields.size > 0 ? "interface" : "union";
}

function refSdl(r: Ref): string {
  return `${"[".repeat(r.list)}${r.named}${"]".repeat(r.list)}`;
}

function fieldSdl(name: string, def: FieldDef): string {
  const args = [...def.args.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${k}: ${refSdl(v)}`);
  const type = refSdl(def.type);
  if (args.length === 0) return `  ${name}: ${type}`;
  const one = `  ${name}(${args.join(", ")}): ${type}`;
  if (one.length <= MAX_WIDTH) return one;
  return [`  ${name}(`, ...args.map((a) => `    ${a}`), `  ): ${type}`].join("\n");
}

const byName = <T extends { name: string }>(a: T, b: T): number => (a.name < b.name ? -1 : 1);

// Arrays of strings are written inline when they fit, so the file is already prettier clean.
function toJson(value: unknown, indent = ""): string {
  if (Array.isArray(value)) {
    if (value.length === 0) return "[]";
    const inner = value.map((v) => toJson(v, `${indent}  `));
    const flat = `[${inner.join(", ")}]`;
    const primitive = value.every((v) => typeof v !== "object");
    if (primitive && indent.length + flat.length + 12 <= MAX_WIDTH) return flat;
    return `[\n${inner.map((s) => `${indent}  ${s}`).join(",\n")}\n${indent}]`;
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value);
    if (entries.length === 0) return "{}";
    const body = entries.map(
      ([k, v]) => `${indent}  ${JSON.stringify(k)}: ${toJson(v, `${indent}  `)}`,
    );
    return `{\n${body.join(",\n")}\n${indent}}`;
  }
  return JSON.stringify(value);
}

export const SDL_HEADER = [
  "# RECONSTRUCTED, not verified.",
  "# Generated by tools/infer-sdl (plan P-001 task T2.6, decision D-004 path 2) from the operation",
  "# documents in spec/graphql/operations. Nothing here was read from Amazon: every leaf is the",
  "# Unverified scalar, every field is nullable, output fields are never lists, and types with no",
  "# observed members are scalars. Every type is flagged in inferred-types.json.",
  "# Do not edit by hand: run npm run spec:infer-sdl. Replaced by introspected SDL if T5.1 succeeds.",
].join("\n");

export function inferSdl(docs: readonly SourceDoc[]): InferResult {
  const parsed = docs.map((d) => ({ file: d.file, ast: parseDoc(d) }));
  const ctx: Ctx = { out: new Map(), inputs: new Map(), varTypes: new Map(), fragments: new Map() };
  const seenOps = new Set<string>();
  for (const { ast } of parsed) {
    for (const def of ast.definitions) {
      if (def.kind === Kind.FRAGMENT_DEFINITION) ctx.fragments.set(def.name.value, def);
    }
  }
  let operations = 0;
  for (const { file, ast } of parsed) {
    for (const def of ast.definitions) {
      if (def.kind !== Kind.OPERATION_DEFINITION) continue;
      if (def.operation === OperationTypeNode.SUBSCRIPTION) {
        throw new Error(`${file}: subscriptions are not supported`);
      }
      const op = opName(def, file);
      if (seenOps.has(op)) throw new Error(`${file}: duplicate operation name ${op}`);
      seenOps.add(op);
      operations += 1;
      const vars = new Map<string, Ref>();
      for (const v of def.variableDefinitions ?? []) {
        vars.set(v.variable.name.value, typeRef(ctx, v.type, op));
      }
      const rootName = def.operation === OperationTypeNode.QUERY ? "Query" : "Mutation";
      const root = outNode(ctx, rootName, op);
      root.root = true;
      walk(ctx, def.selectionSet.selections, root, vars, op, []);
    }
  }
  if (!ctx.out.has("Query")) throw new Error("no query operation: a schema needs a Query type");

  // Abstract types: shared selections become interface fields that each fragment type repeats.
  for (const node of ctx.out.values()) {
    if (node.members.size === 0) continue;
    if (node.root || node.fromFragment) {
      throw new Error(`${node.name}: nested or root abstract selections are not supported`);
    }
    for (const m of node.members) {
      const member = ctx.out.get(m);
      if (!member || member.members.size > 0) {
        throw new Error(`${node.name}: fragment type ${m} cannot also be abstract`);
      }
      if (node.fields.size > 0) member.implementsOf.add(node.name);
      for (const [fname, def] of node.fields) {
        const own = member.fields.get(fname);
        if (!own) {
          member.fields.set(fname, def);
        } else if (refKey(own.type) !== refKey(def.type)) {
          throw new Error(`${m}.${fname} conflicts with interface ${node.name}`);
        }
      }
    }
  }
  for (const node of ctx.out.values()) {
    if (node.fields.size === 0 && node.members.size === 0) {
      throw new Error(`${node.name}: no selectable fields observed`);
    }
  }

  // Kind of every remaining name: inputs with fields stay inputs, everything else is a scalar.
  const scalars = new Map<string, { reason: string; usedBy: Set<string> }>();
  scalars.set(UNVERIFIED, {
    reason: "leaf type of every selection leaf and literal value, mapped to unknown by codegen",
    usedBy: new Set(),
  });
  const inputs = new Map<string, InNode>();
  for (const node of ctx.inputs.values()) {
    if (node.fields.size > 0) inputs.set(node.name, node);
    else {
      scalars.set(node.name, {
        reason: "input object literal with no observed fields, declared as scalar",
        usedBy: node.usedBy,
      });
    }
  }
  for (const [name, usedBy] of ctx.varTypes) {
    if (inputs.has(name) || scalars.has(name)) continue;
    scalars.set(name, {
      reason:
        "named variable type with no observed members or fields, declared as scalar " +
        "(an empty enum or input object is invalid SDL)",
      usedBy,
    });
  }
  for (const name of [...ctx.out.keys(), ...inputs.keys(), ...scalars.keys()]) {
    const kinds = [ctx.out.has(name), inputs.has(name), scalars.has(name)].filter(Boolean).length;
    if (kinds > 1) throw new Error(`type name ${name} is inferred as more than one kind`);
  }

  const inferred: InferredType[] = [];
  const blocks: { name: string; sdl: string }[] = [];
  for (const [name, s] of scalars) {
    inferred.push({
      name,
      kind: "scalar",
      reason: s.reason,
      fields: [],
      implements: [],
      members: [],
      usedBy: [...s.usedBy].sort(),
    });
    blocks.push({ name, sdl: `scalar ${name}` });
  }
  for (const node of inputs.values()) {
    const names = [...node.fields.keys()].sort();
    inferred.push({
      name: node.name,
      kind: "input",
      reason: "input object built from literal arguments, field types unknown",
      fields: names,
      implements: [],
      members: [],
      usedBy: [...node.usedBy].sort(),
    });
    const lines = names.map((n) => `  ${n}: ${refSdl(node.fields.get(n) as Ref)}`);
    blocks.push({ name: node.name, sdl: `input ${node.name} {\n${lines.join("\n")}\n}` });
  }
  for (const node of ctx.out.values()) {
    const kind = outKind(node);
    const names = [...node.fields.keys()].sort();
    const members = [...node.members].sort();
    const impl = [...node.implementsOf].sort();
    const reason = node.root
      ? "root operation type, fields are the root fields of the operation documents"
      : kind === "interface"
        ? "abstract field: shared selections are interface fields, inline fragments implement it"
        : kind === "union"
          ? "abstract field with only inline fragment selections"
          : node.fromFragment
            ? "named by an inline fragment type condition, fields from its selections"
            : "named from the selection path, fields from its selections";
    inferred.push({
      name: node.name,
      kind,
      reason,
      fields: names,
      implements: impl,
      members,
      usedBy: [...node.usedBy].sort(),
    });
    if (kind === "union") {
      const one = `union ${node.name} = ${members.join(" | ")}`;
      blocks.push({
        name: node.name,
        sdl:
          one.length <= MAX_WIDTH
            ? one
            : `union ${node.name} =\n${members.map((m) => `  | ${m}`).join("\n")}`,
      });
      continue;
    }
    const lines = names.map((n) => fieldSdl(n, node.fields.get(n) as FieldDef));
    const head = `${kind === "interface" ? "interface" : "type"} ${node.name}${
      impl.length > 0 ? ` implements ${impl.join(" & ")}` : ""
    }`;
    blocks.push({ name: node.name, sdl: `${head} {\n${lines.join("\n")}\n}` });
  }
  const rank = (n: string): number => (n === "Query" ? 0 : n === "Mutation" ? 1 : 2);
  const order = (a: { name: string }, b: { name: string }): number =>
    rank(a.name) - rank(b.name) || byName(a, b);
  blocks.sort(order);
  inferred.sort(order);
  const sdl = `${SDL_HEADER}\n\n${blocks.map((b) => b.sdl).join("\n\n")}\n`;

  validateAll(sdl, parsed);

  const fieldCount = inferred.reduce((n, t) => n + t.fields.length, 0);
  const json = `${toJson({
    status: "RECONSTRUCTED",
    label: "INFERRED",
    generatedBy: "tools/infer-sdl",
    note: "Every type below was inferred from the operation documents, none is verified against Amazon.",
    counts: { operations, types: inferred.length, fields: fieldCount },
    types: inferred,
  })}\n`;
  return { sdl, inferred, json, operations, fieldCount };
}

function parseDoc(d: SourceDoc): DocumentNode {
  try {
    return parse(d.source);
  } catch (err) {
    throw new Error(`${d.file}: ${err instanceof Error ? err.message : "parse failed"}`, {
      cause: err,
    });
  }
}

// The validation pass: every operation must validate against the schema built from the SDL.
function validateAll(sdl: string, docs: { file: string; ast: DocumentNode }[]): void {
  const schema = buildSchema(sdl);
  const errors: string[] = [];
  for (const { file, ast } of docs) {
    for (const e of validate(schema, ast)) errors.push(`${file}: ${e.message}`);
  }
  if (errors.length > 0) {
    throw new Error(`reconstructed schema does not validate:\n${errors.join("\n")}`);
  }
}
