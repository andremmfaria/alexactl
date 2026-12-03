import { sanitizeHeaders, type HeaderContext, type HeaderProvider } from "./headers.js";
import { p0HeaderProvider } from "./p0.js";
import { defaultClassify } from "./classify.js";
import {
  fail,
  type ApiResult,
  type ClassifyFn,
  type Credentials,
  type HttpMethod,
  type HttpResponse,
  type HttpTransport,
  type LibError,
  type OperationRef,
} from "./types.js";

export interface RuntimeDeps {
  readonly transport: HttpTransport;
  readonly credentials: Credentials;
  /** Defaults to the P0 headers. */
  readonly headerProvider?: HeaderProvider;
  /** Defaults to a minimal stub; T3.5 supplies classifyResponse. */
  readonly classify?: ClassifyFn;
  readonly newRequestId?: () => string;
  readonly timeoutMs?: number;
}

const HOST = /^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?(:\d{1,5})?$/;

export interface Sent {
  readonly response: HttpResponse;
}

/** The one place a request is built and sent. Exactly one transport call per invocation. */
export class Runtime {
  readonly classify: ClassifyFn;
  constructor(private readonly deps: RuntimeDeps) {
    this.classify = deps.classify ?? defaultClassify;
  }

  async send(args: {
    readonly op: OperationRef;
    readonly method: HttpMethod;
    readonly path: string;
    readonly scope: HeaderContext["scope"];
    readonly body?: unknown;
  }): Promise<ApiResult<HttpResponse>> {
    const { credentials: creds, transport } = this.deps;
    const host = creds.host();
    if (!HOST.test(host)) return fail(this.err(args.op, "transport", "invalid host"));
    if (args.method !== "GET" && creds.csrf() === "") {
      return fail(this.err(args.op, "auth", "missing csrf value"));
    }
    const provider = this.deps.headerProvider ?? p0HeaderProvider;
    const identity = sanitizeHeaders(
      provider.headers({
        protocol: args.op.protocol,
        operationId: args.op.id,
        write: args.op.write,
        scope: args.scope,
        credentials: creds,
      }),
    );
    const headers: Record<string, string> = { Accept: "application/json", ...identity };
    if (args.body !== undefined) headers["Content-Type"] = "application/json";
    headers["x-amzn-RequestId"] = (this.deps.newRequestId ?? defaultRequestId)();
    let response: HttpResponse;
    try {
      response = await transport.request({
        method: args.method,
        host,
        path: args.path,
        headers,
        ...(args.body !== undefined ? { body: JSON.stringify(args.body) } : {}),
        ...(this.deps.timeoutMs !== undefined ? { timeoutMs: this.deps.timeoutMs } : {}),
        // Only a GET is ever marked replayable. The runtime itself never replays.
        idempotent: args.method === "GET",
      });
    } catch {
      // The thrown value may carry request details; keep none of it.
      return fail(this.err(args.op, "transport", "transport failure"));
    }
    const bad = this.classify(response, args.op);
    return bad ? fail(bad) : { status: "ok", data: response };
  }

  err(op: OperationRef, kind: LibError["kind"], message: string): LibError {
    return { kind, message, operation: op.id };
  }
}

function defaultRequestId(): string {
  return globalThis.crypto.randomUUID();
}
