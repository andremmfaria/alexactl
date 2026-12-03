import {
  Kind,
  OperationTypeNode,
  getNamedType,
  isEnumType,
  isListType,
  isNonNullType,
  isObjectType,
  isInterfaceType,
  parse,
  type FragmentDefinitionNode,
  type GraphQLNamedType,
  type GraphQLSchema,
  type GraphQLType,
  type OperationDefinitionNode,
  type SelectionSetNode,
} from "graphql";

// Intermediate shape description (plan D9) derived from either source: selection sets over the
// reconstructed SDL, or JSON Schema objects of the OpenAPI. No tolerance policy lives here, only
// structure. emit.ts turns a Shape into zod text and owns the policy.

export type Shape =
  | { k: "any" | "str" | "num" | "bool" }
  | { k: "enum"; name: string; values: string[] }
  | { k: "arr"; of: Shape }
  // maybe: list-ness is not observable from a selection set (reconstructed SDL), accept both.
  | { k: "obj"; f: Map<string, Shape>; maybe?: boolean };

const obj = (f: Map<string, Shape> = new Map(), maybe = false): Shape => ({ k: "obj", f, maybe });

export function mergeInto(into: Map<string, Shape>, from: Map<string, Shape>): void {
  for (const [name, s] of from) {
    const old = into.get(name);
    if (old?.k === "obj" && s.k === "obj") mergeInto(old.f, s.f);
    else if (old === undefined) into.set(name, s);
  }
}

function leaf(t: GraphQLNamedType | undefined): Shape {
  if (t && isEnumType(t))
    return { k: "enum", name: t.name, values: t.getValues().map((v) => v.name) };
  const known = { String: "str", ID: "str", Int: "num", Float: "num", Boolean: "bool" } as const;
  const k = t ? (known as Record<string, "str" | "num" | "bool">)[t.name] : undefined;
  return { k: k ?? "any" };
}

const listDepth = (t: GraphQLType): number =>
  isNonNullType(t) ? listDepth(t.ofType) : isListType(t) ? 1 + listDepth(t.ofType) : 0;

interface Ctx {
  schema: GraphQLSchema;
  frags: Map<string, FragmentDefinitionNode>;
}

function select(ctx: Ctx, parent: GraphQLNamedType | undefined, set: SelectionSetNode): Shape {
  const f = new Map<string, Shape>();
  let typed = false;
  for (const sel of set.selections) {
    if (sel.kind === Kind.FIELD) {
      const key = sel.alias?.value ?? sel.name.value;
      const def =
        parent && (isObjectType(parent) || isInterfaceType(parent))
          ? parent.getFields()[sel.name.value]
          : undefined;
      const named = def ? getNamedType(def.type) : undefined;
      let shape: Shape = sel.name.value === "__typename" ? { k: "str" } : leaf(named);
      if (sel.selectionSet) {
        shape = select(ctx, named, sel.selectionSet);
        if (def && listDepth(def.type) === 0 && shape.k === "obj") shape.maybe = true;
      }
      for (let i = def ? listDepth(def.type) : 0; i > 0; i--) shape = { k: "arr", of: shape };
      mergeInto(f, new Map([[key, shape]]));
    } else {
      typed = true;
      const frag = sel.kind === Kind.INLINE_FRAGMENT ? sel : ctx.frags.get(sel.name.value);
      if (!frag) throw new Error("emit-zod: unknown fragment spread");
      const cond = frag.typeCondition?.name.value;
      const under = (cond && ctx.schema.getType(cond)) || parent;
      const inner = select(ctx, under, frag.selectionSet);
      if (inner.k === "obj") mergeInto(f, inner.f);
    }
  }
  // Unknown union members and interface implementations stay readable through __typename.
  if (typed) mergeInto(f, new Map<string, Shape>([["__typename", { k: "str" }]]));
  return obj(f);
}

export function fromGraphql(
  schema: GraphQLSchema,
  source: string,
): { name: string; shape: Shape } | undefined {
  const doc = parse(source);
  const frags = new Map<string, FragmentDefinitionNode>();
  let op: OperationDefinitionNode | undefined;
  for (const d of doc.definitions) {
    if (d.kind === Kind.FRAGMENT_DEFINITION) frags.set(d.name.value, d);
    if (d.kind === Kind.OPERATION_DEFINITION) op = d;
  }
  if (!op?.name) return undefined;
  const root =
    op.operation === OperationTypeNode.QUERY ? schema.getQueryType() : schema.getMutationType();
  return {
    name: op.name.value,
    shape: select({ schema, frags }, root ?? undefined, op.selectionSet),
  };
}

interface Json {
  type?: string | string[];
  properties?: Record<string, Json>;
  items?: Json;
  enum?: unknown[];
  $ref?: string;
  allOf?: Json[];
  oneOf?: Json[];
  anyOf?: Json[];
}

// JSON Schema to Shape. `hint` names an inline enum for its KNOWN_ list; `seen` stops $ref cycles.
export function fromJson(s: Json, comps: Record<string, Json>, hint: string, seen = 0): Shape {
  if (seen > 8) return { k: "any" };
  const next = (x: Json, h: string): Shape => fromJson(x, comps, h, seen + 1);
  if (s.$ref) {
    const name = s.$ref.replace("#/components/schemas/", "");
    const target = comps[name];
    return target ? next(target, name) : { k: "any" };
  }
  const members = s.allOf ?? s.oneOf ?? s.anyOf;
  if (members) {
    const f = new Map<string, Shape>();
    for (const m of members) {
      const sh = next(m, hint);
      if (sh.k !== "obj") return { k: "any" };
      mergeInto(f, sh.f);
    }
    return obj(f);
  }
  if (s.enum && s.enum.every((v) => typeof v === "string")) {
    return { k: "enum", name: hint, values: s.enum };
  }
  const t = Array.isArray(s.type) ? s.type.find((x) => x !== "null") : s.type;
  if (t === "string") return { k: "str" };
  if (t === "integer" || t === "number") return { k: "num" };
  if (t === "boolean") return { k: "bool" };
  if (t === "array") return { k: "arr", of: s.items ? next(s.items, hint) : { k: "any" } };
  if (t === "object" || s.properties) {
    const f = new Map<string, Shape>();
    for (const [n, p] of Object.entries(s.properties ?? {})) f.set(n, next(p, `${hint}_${n}`));
    return obj(f);
  }
  return { k: "any" };
}
