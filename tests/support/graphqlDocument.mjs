// Test-only GraphQL document classifier shared by the e2e network mock (networkMock.mjs, runs in
// the CLI child process) and the sandbox read only check (sandbox.ts). It must stay dependency
// free because the mock is preloaded with plain node.
//
// It is a tokenizer-level scan, not a validator: comments and strings (including block strings)
// are blanked first, then the top level definitions are walked by brace depth. That is enough to
// tell `mutation` the operation keyword from `mutation` inside a comment, a string, a field name
// or an operation name, which a regex on the raw text cannot.

function blank(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "#") {
      while (i < src.length && src[i] !== "\n" && src[i] !== "\r") i++;
      out += " ";
    } else if (src.startsWith('"""', i)) {
      i += 3;
      while (i < src.length && !src.startsWith('"""', i)) i += src.startsWith('\\"""', i) ? 4 : 1;
      i += 3;
      out += " ";
    } else if (c === '"') {
      i++;
      while (i < src.length && src[i] !== '"' && src[i] !== "\n") i += src[i] === "\\" ? 2 : 1;
      i++;
      out += " ";
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

// Returns the operation definitions of a document in order: [{ type, name }]. `type` is "query",
// "mutation" or "subscription"; `name` is null for anonymous operations. Fragment definitions are
// skipped. Returns null when the text has no recognisable definition or unbalanced brackets.
export function parseOperations(source) {
  const text = blank(String(source ?? ""));
  const token = /[A-Za-z_][A-Za-z0-9_]*|[{}()[\]]|[^\sA-Za-z0-9_{}()[\]]+|\d+/g;
  const ops = [];
  let depth = 0;
  // `pending` is set after a top level keyword until the definition's name is read.
  let pending = null;
  let sawDefinition = false;
  let m;
  while ((m = token.exec(text)) !== null) {
    const t = m[0];
    if (t === "{" || t === "(" || t === "[") {
      if (depth === 0 && t === "{" && pending === null) {
        ops.push({ type: "query", name: null });
        sawDefinition = true;
      }
      if (depth === 0 && pending !== null && (t === "{" || t === "(")) pending = null;
      depth++;
    } else if (t === "}" || t === ")" || t === "]") {
      depth--;
      if (depth < 0) return null;
    } else if (depth === 0 && /^[A-Za-z_]/.test(t)) {
      if (pending === null) {
        if (t === "query" || t === "mutation" || t === "subscription") {
          const op = { type: t, name: null };
          ops.push(op);
          pending = { keyword: t, op };
          sawDefinition = true;
        } else if (t === "fragment") {
          pending = { keyword: t, op: null };
          sawDefinition = true;
        }
      } else if (pending.op !== null && pending.op.name === null) {
        pending.op.name = t;
      }
    }
  }
  if (depth !== 0 || !sawDefinition) return null;
  return ops;
}

// "read" only when every operation in the document is a query; "write" for any mutation or
// subscription; "unknown" when the text cannot be parsed (callers treat it as not a read).
export function classifyDocument(source) {
  const ops = parseOperations(source);
  if (ops === null || ops.length === 0) return "unknown";
  return ops.every((o) => o.type === "query") ? "read" : "write";
}

// Name of the first operation, or null.
export function operationName(source) {
  const ops = parseOperations(source);
  return ops?.[0]?.name ?? null;
}
