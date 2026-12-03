import type { TypedDocumentString } from "../generated/graphql/graphql.js";
import { Runtime, type RuntimeDeps } from "./core.js";
import { graphqlValidators, parseOperation } from "./registry.js";
import {
  fail,
  ok,
  type ApiResult,
  type GraphqlErrorItem,
  type LibError,
  type OperationRef,
  type ValidationIssue,
} from "./types.js";

export const GRAPHQL_PATH = "/nexus/v1/graphql";

type VarsArg<V> = V extends Record<string, never> ? [variables?: V] : [variables: V];

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function errorItems(errors: unknown): GraphqlErrorItem[] {
  const list = Array.isArray(errors) ? (errors as unknown[]) : [errors];
  return list.map((e): GraphqlErrorItem => {
    if (!isRecord(e)) return { message: "malformed error item" };
    const ext = e["extensions"];
    const code = isRecord(ext) && typeof ext["code"] === "string" ? ext["code"] : undefined;
    const path = Array.isArray(e["path"])
      ? (e["path"] as unknown[]).filter(
          (p): p is string | number => typeof p === "string" || typeof p === "number",
        )
      : undefined;
    return {
      message:
        typeof e["message"] === "string" ? e["message"].slice(0, 300) : "malformed error item",
      ...(code !== undefined ? { code } : {}),
      ...(path !== undefined ? { path } : {}),
    };
  });
}

/**
 * One POST of a plain `{query, variables}` object per run() call. No batching, no extensions, no
 * persisted query hash, no retry. Any `errors` entry is a failure and the data is dropped.
 */
export class GraphqlClient {
  private readonly rt: Runtime;
  constructor(deps: RuntimeDeps) {
    this.rt = new Runtime(deps);
  }

  async run<TResult, TVariables>(
    document: TypedDocumentString<TResult, TVariables>,
    ...rest: VarsArg<TVariables>
  ): Promise<ApiResult<TResult>> {
    const text = String(document);
    const parsed = parseOperation(text);
    const name = parsed?.name ?? "unknown";
    const op: OperationRef = { protocol: "graphql", id: name, write: parsed?.kind === "mutation" };
    const schema = parsed ? graphqlValidators.get(parsed.name) : undefined;
    // Refuse before any traffic when the document has no validator.
    if (!parsed || !schema) {
      return fail({
        kind: "shape",
        message: "no validator registered for this operation",
        operation: name,
      });
    }
    const sent = await this.rt.send({
      op,
      method: "POST",
      path: GRAPHQL_PATH,
      scope: "all",
      body: { query: text, variables: rest[0] ?? {} },
    });
    if (sent.status === "error") return sent;
    const body = sent.data.body;
    if (!isRecord(body)) return fail(this.rt.err(op, "shape", "response is not a JSON object"));
    const errors = body["errors"];
    if (
      errors !== undefined &&
      errors !== null &&
      !(Array.isArray(errors) && errors.length === 0)
    ) {
      const items = errorItems(errors);
      const e: LibError = {
        kind: "graphqlErrors",
        message: `${String(items.length)} graphql error(s)`,
        operation: name,
        graphqlErrors: items,
      };
      return fail(e);
    }
    const data = body["data"];
    if (data === undefined || data === null)
      return fail(this.rt.err(op, "shape", "response has no data"));
    const r = schema.safeParse(data);
    if (!r.success) {
      const issues: ValidationIssue[] = r.error.issues.map((i) => ({
        path: i.path.filter((p): p is string | number => typeof p !== "symbol"),
        code: i.code,
      }));
      return fail({
        kind: "shape",
        message: "response failed validation",
        operation: name,
        issues,
      });
    }
    return ok(data as TResult);
  }
}
