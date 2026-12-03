import { Kind, OperationTypeNode, parse } from "graphql";
import type { Clock } from "../../../lib/alexa-client/src/identity/index.js";
import {
  GRAPHQL_PATH,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
} from "@andremmfaria/alexa-client";

// Safety guards of the live read harness (plan T5.0, D10, D12, D-029). This is a different
// mechanism from tests/support/live.ts (the CLI based opt in tests): nothing here widens that
// allow list. Every check fails closed: when a request cannot be proven to be a plain read, it is
// refused before the transport sees it.

export const READ_CAP = Object.freeze({
  /** D-029: per run read cap and spacing, taken from reference/ops/safety.md. */
  maxRequests: 60,
  spacingMs: 600,
});

export type RefusalReason =
  | "parse-error"
  | "not-a-query"
  | "unnamed-operation"
  | "multiple-operations"
  | "no-operation"
  | "non-executable-definition"
  | "non-get-rest"
  | "graphql-not-post"
  | "bad-graphql-body"
  | "halted"
  | "read-cap"
  | "bad-scratch-dir";

export class GuardRefusal extends Error {
  constructor(readonly reason: RefusalReason) {
    super(`refused: ${reason}`);
    this.name = "GuardRefusal";
  }
}

export interface ReadDocument {
  readonly kind: "query";
  readonly name: string;
}

/**
 * Accepts a document only when graphql-js parses it into exactly one operation, that operation
 * is a named `query`, and nothing else but fragments is defined. A substring test is not used:
 * the word `mutation` in a comment, a string or a field name is harmless, and a real mutation
 * is refused wherever it sits. A parse error refuses (fail closed).
 */
export function checkReadDocument(text: string): ReadDocument {
  let doc;
  try {
    doc = parse(text, { noLocation: true });
  } catch {
    throw new GuardRefusal("parse-error");
  }
  const operations = doc.definitions.filter((d) => d.kind === Kind.OPERATION_DEFINITION);
  if (
    operations.length !== doc.definitions.filter((d) => d.kind !== Kind.FRAGMENT_DEFINITION).length
  ) {
    throw new GuardRefusal("non-executable-definition");
  }
  if (operations.length === 0) throw new GuardRefusal("no-operation");
  if (operations.length > 1) throw new GuardRefusal("multiple-operations");
  const op = operations[0];
  if (op?.kind !== Kind.OPERATION_DEFINITION) throw new GuardRefusal("no-operation");
  if (op.operation !== OperationTypeNode.QUERY) throw new GuardRefusal("not-a-query");
  if (op.name === undefined) throw new GuardRefusal("unnamed-operation");
  return { kind: "query", name: op.name.value };
}

const GRAPHQL_BODY_KEYS = new Set(["query", "variables"]);

/**
 * One request as the library built it. A GraphQL POST must carry exactly `{query, variables}`
 * with a read document (no batch array, no extensions or persisted query field). Anything else on
 * a non GraphQL path must be a GET without a body.
 */
export function checkReadRequest(req: HttpRequest): ReadDocument | null {
  if (req.path !== GRAPHQL_PATH) {
    if (req.method !== "GET" || req.body !== undefined) throw new GuardRefusal("non-get-rest");
    return null;
  }
  if (req.method !== "POST") throw new GuardRefusal("graphql-not-post");
  let body: unknown;
  try {
    body = req.body === undefined ? undefined : JSON.parse(req.body);
  } catch {
    throw new GuardRefusal("bad-graphql-body");
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new GuardRefusal("bad-graphql-body");
  }
  const record = body as Record<string, unknown>;
  if (Object.keys(record).some((k) => !GRAPHQL_BODY_KEYS.has(k))) {
    throw new GuardRefusal("bad-graphql-body");
  }
  if (typeof record["query"] !== "string") throw new GuardRefusal("bad-graphql-body");
  return checkReadDocument(record["query"]);
}

export interface GuardDeps {
  /** The `live-halt` kill switch; checked before every single request. */
  readonly isHalted: () => Promise<boolean>;
  readonly clock: Clock;
  readonly maxRequests?: number;
  readonly spacingMs?: number;
}

/**
 * Wraps the real transport. Per request: read check, halt check, the per run cap, then the
 * spacing sleep. The answer is kept as data (`last`) and never interpreted here.
 */
export class GuardedTransport implements HttpTransport {
  private count = 0;
  private lastSentAt: number | undefined;
  private lastAnswer: HttpResponse | undefined;
  private readonly refusalLog: RefusalReason[] = [];

  constructor(
    private readonly inner: HttpTransport,
    private readonly deps: GuardDeps,
  ) {}

  get sentCount(): number {
    return this.count;
  }
  get last(): HttpResponse | undefined {
    return this.lastAnswer;
  }
  get refusals(): readonly RefusalReason[] {
    return this.refusalLog;
  }

  async request(req: HttpRequest): Promise<HttpResponse> {
    try {
      checkReadRequest(req);
      if (await this.deps.isHalted()) throw new GuardRefusal("halted");
      if (this.count >= (this.deps.maxRequests ?? READ_CAP.maxRequests)) {
        throw new GuardRefusal("read-cap");
      }
    } catch (err) {
      if (err instanceof GuardRefusal) this.refusalLog.push(err.reason);
      throw err;
    }
    const spacing = this.deps.spacingMs ?? READ_CAP.spacingMs;
    if (this.lastSentAt !== undefined) {
      const wait = this.lastSentAt + spacing - this.deps.clock.now();
      if (wait > 0) await this.deps.clock.sleep(wait);
    }
    this.count += 1;
    this.lastSentAt = this.deps.clock.now();
    const answer = await this.inner.request(req);
    this.lastAnswer = answer;
    return answer;
  }
}
