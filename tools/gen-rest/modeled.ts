// Reads the hand written modeled tier (spec/rest/modeled/*.tsp) just far enough to know which
// operations it defines, so the generator can skip them (plan D2: one definition per operation).
// The tier follows a strict block convention: @route, a verb decorator, optional @operationId, then
// `op Name(`. A block that breaks the convention throws, it is never guessed at.

export type Verb = "GET" | "POST" | "PUT" | "DELETE";

export interface ModeledOp {
  operationId: string;
  method: Verb;
  path: string;
}

const ROUTE = /^@route\("([^"]+)"\)$/;
const VERB = /^@(get|post|put|delete)$/;
const OPID = /^@operationId\("([A-Za-z0-9_]+)"\)$/;
const OP = /^op ([A-Za-z_][A-Za-z0-9_]*)\(/;

export function parseModeled(text: string): ModeledOp[] {
  const out: ModeledOp[] = [];
  let route: string | undefined;
  let verb: Verb | undefined;
  let opId: string | undefined;
  for (const [i, line] of text.split("\n").entries()) {
    const at = `modeled: line ${i + 1}`;
    let m: RegExpExecArray | null;
    if ((m = ROUTE.exec(line))) {
      if (route !== undefined) throw new Error(`${at}: @route without an op before it`);
      route = m[1];
    } else if ((m = VERB.exec(line))) {
      verb = (m[1] ?? "").toUpperCase() as Verb;
    } else if ((m = OPID.exec(line))) {
      opId = m[1];
    } else if ((m = OP.exec(line))) {
      if (route === undefined || verb === undefined) {
        throw new Error(`${at}: op without @route and a verb decorator`);
      }
      out.push({ operationId: opId ?? m[1] ?? "", method: verb, path: route });
      route = verb = opId = undefined;
    }
  }
  if (route !== undefined) throw new Error("modeled: trailing @route without an op");
  return out;
}

// Placeholder names do not matter for identity: OpenAPI treats /a/{x} and /a/{y} as one path.
export const normalizePath = (p: string): string => p.replace(/\{[^}]+\}/g, "{}");

export const placeholderNames = (p: string): string[] =>
  [...p.matchAll(/\{([^}]+)\}/g)].map((m) => m[1] ?? "");
