import {
  restOperations,
  type RestOperation,
  type RestOperationId,
} from "../generated/rest/operations.js";
import { buildRequestPath, type PathValues } from "../rest/path.js";
import { Runtime, type RuntimeDeps } from "./core.js";
import { restValidators } from "./registry.js";
import { fail, ok, type ApiResult, type OperationRef, type ValidationIssue } from "./types.js";

export interface RestCallOptions {
  /** Path placeholders and query parameters by name. */
  readonly params?: PathValues;
  /** Sent as JSON text. Ignored for GET. */
  readonly body?: unknown;
}

const byId: ReadonlyMap<string, RestOperation> = new Map(restOperations.map((o) => [o.id, o]));

/** One request per call, from the generated operation table. No retry. Deprecated ops are absent. */
export class RestClient {
  private readonly rt: Runtime;
  constructor(deps: RuntimeDeps) {
    this.rt = new Runtime(deps);
  }

  async call(id: RestOperationId, opts: RestCallOptions = {}): Promise<ApiResult<unknown>> {
    const entry = byId.get(id);
    const ref: OperationRef = {
      protocol: "rest",
      id,
      write: entry !== undefined && entry.method !== "GET",
    };
    const schema = restValidators.get(id);
    if (!entry || !schema) {
      return fail({ kind: "shape", message: "unknown or unexported operation", operation: id });
    }
    let path: string;
    try {
      path = buildRequestPath(entry, opts.params);
    } catch {
      return fail({ kind: "shape", message: "missing path parameter", operation: id });
    }
    const sent = await this.rt.send({
      op: ref,
      method: entry.method,
      path,
      scope: entry.path.startsWith("/api/behaviors") ? "routines" : "all",
      ...(entry.method !== "GET" && opts.body !== undefined ? { body: opts.body } : {}),
    });
    if (sent.status === "error") return sent;
    const r = schema.safeParse(sent.data.body);
    if (!r.success) {
      const issues: ValidationIssue[] = r.error.issues.map((i) => ({
        path: i.path.filter((p): p is string | number => typeof p !== "symbol"),
        code: i.code,
      }));
      return fail({ kind: "shape", message: "response failed validation", operation: id, issues });
    }
    return ok(sent.data.body);
  }
}
