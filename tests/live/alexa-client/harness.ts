import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  GRAPHQL_PATH,
  Runtime,
  classifyResponse,
  type ApiResult,
  type ClassifyFn,
  type Credentials,
  type HttpRequest,
  type HttpResponse,
  type HttpTransport,
  type LibErrorKind,
  type OperationRef,
} from "@andremmfaria/alexa-client";
import { Ladder, headerProviderFor } from "../../../lib/alexa-client/src/identity/index.js";
import type {
  Clock,
  IdentityStore,
  ProfileId,
} from "../../../lib/alexa-client/src/identity/index.js";
import { ensurePrivateDir, writePrivateFile } from "../../../src/utils/privateFs.js";
import {
  GuardRefusal,
  GuardedTransport,
  checkReadDocument,
  type GuardDeps,
  type RefusalReason,
} from "./guard.js";

// Live read harness core (plan T5.0, D10). One named read document, given variables, one send.
// The raw answer goes to a 0600 file in a 0700 scratch directory outside the repo. Stdout gets
// classes and counts only; an answer body is untrusted data and is never evaluated, parsed for
// instructions or echoed.

export type Mode = "dry" | "send";

export interface HarnessOptions {
  readonly mode: Mode;
  readonly documentName: string;
  readonly documentText: string;
  readonly variables: Readonly<Record<string, unknown>>;
  /** Enables the D6 ladder on a 403 or HTML answer. Needs OG-LADDER in the store. */
  readonly identityProbe: boolean;
  readonly host: string;
  /** Required for mode send: the transport over RemoteHttpLike (T4.1 bridge) or a fake. */
  readonly transport?: HttpTransport;
  readonly credentials: Credentials;
  readonly store: IdentityStore;
  readonly clock: Clock;
  readonly scratchDir: string;
  /** The scratch directory must not be inside this directory. */
  readonly repoRoot: string;
  readonly print: (line: string) => void;
  /** Overrides for tests of the cap. */
  readonly limits?: Pick<GuardDeps, "maxRequests" | "spacingMs">;
}

export type ResultClass = "ok" | LibErrorKind | "refused";

export interface HarnessResult {
  readonly outcome: "dry" | "sent" | "refused";
  readonly class: ResultClass;
  readonly refusal?: RefusalReason;
  readonly sent: number;
  readonly scratchFile?: string;
  readonly ladder?: string;
}

const tail = (value: unknown): string => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  return text.length <= 6 ? "***" : `...${text.slice(-6)}`;
};

/** Variable values are ids: only the last 6 characters are shown, as in the D12 confirmation. */
function describeVariables(vars: Readonly<Record<string, unknown>>): string {
  const keys = Object.keys(vars);
  if (keys.length === 0) return "none";
  return keys.map((k) => `${k}=${tail(vars[k])}`).join(" ");
}

function assertScratchDir(dir: string, repoRoot: string): void {
  const resolved = path.resolve(dir);
  const root = path.resolve(repoRoot);
  if (resolved === root || resolved.startsWith(root + path.sep)) {
    throw new GuardRefusal("bad-scratch-dir");
  }
  ensurePrivateDir(resolved);
  const stat = fs.lstatSync(resolved);
  if (stat.isSymbolicLink() || !stat.isDirectory()) throw new GuardRefusal("bad-scratch-dir");
  // An existing directory keeps its mode: refuse one that group or other can enter.
  if (process.platform !== "win32" && (stat.mode & 0o077) !== 0) {
    throw new GuardRefusal("bad-scratch-dir");
  }
}

function writeScratch(dir: string, operation: string, answer: HttpResponse | undefined): string {
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const file = path.join(path.resolve(dir), `${stamp}-${operation}.json`);
  writePrivateFile(file, JSON.stringify(answer ?? null), { exclusive: true });
  return file;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** Counts only: no key names beyond the fixed words below, no values, no body text. */
function describeAnswer(answer: HttpResponse | undefined): string {
  if (answer === undefined) return "answer=none";
  const body = answer.body;
  const bytes = Buffer.byteLength(JSON.stringify(body ?? null));
  if (typeof body === "string") return `answer=text bytes=${String(bytes)}`;
  if (!isRecord(body))
    return `answer=${body === undefined ? "empty" : "json"} bytes=${String(bytes)}`;
  const data = body["data"];
  const errors = body["errors"];
  const dataKeys = isRecord(data) ? Object.keys(data).length : 0;
  const errorCount = Array.isArray(errors) ? errors.length : errors === undefined ? 0 : 1;
  return `answer=json bytes=${String(bytes)} dataKeys=${String(dataKeys)} errors=${String(errorCount)}`;
}

// The bridge never sees a status code (T0.4): a failure arrives as an error text. The ladder
// judges trouble by status, so a failure the library classifier names as a 403, 429 or 401 class
// is given that status here, otherwise a refused attempt would look like a clean answer.
const CLASS_STATUS: Partial<Record<LibErrorKind, number>> = {
  ambiguousForbidden: 403,
  rateLimited: 429,
  auth: 401,
};

function statusStamped(inner: HttpTransport, op: OperationRef): HttpTransport {
  return {
    request: async (req) => {
      const res = await inner.request(req);
      if (res.status !== undefined) return res;
      const bad = classifyResponse(res, op);
      const status = bad ? CLASS_STATUS[bad.kind] : undefined;
      return status === undefined ? res : { ...res, status };
    },
  };
}

function hasGraphqlErrors(answer: HttpResponse | undefined): boolean {
  const body = answer?.body;
  if (!isRecord(body)) return false;
  const errors = body["errors"];
  return errors !== undefined && errors !== null && !(Array.isArray(errors) && errors.length === 0);
}

/** A transport that only records the request it is given, for the dry listing and the ladder. */
class CaptureTransport implements HttpTransport {
  captured: HttpRequest | undefined;
  request(req: HttpRequest): Promise<HttpResponse> {
    this.captured = req;
    return Promise.resolve({});
  }
}

const READ_OP = (name: string): OperationRef => ({ protocol: "graphql", id: name, write: false });

export async function runHarness(opts: HarnessOptions): Promise<HarnessResult> {
  const { print } = opts;
  let operation: string;
  try {
    // Fail closed before anything else: the document is the first thing judged.
    operation = checkReadDocument(opts.documentText).name;
  } catch (err) {
    const refusal = err instanceof GuardRefusal ? err.reason : "parse-error";
    print(`refused: ${refusal}`);
    return { outcome: "refused", class: "refused", refusal, sent: 0 };
  }
  const documentHash = createHash("sha256").update(opts.documentText).digest("hex").slice(0, 16);
  const op = READ_OP(operation);
  const body = { query: opts.documentText, variables: opts.variables };

  const buildFor = async (
    profile: ProfileId,
    credentials: Credentials,
  ): Promise<HttpRequest | undefined> => {
    const capture = new CaptureTransport();
    await new Runtime({
      transport: capture,
      credentials,
      headerProvider: headerProviderFor(profile),
    }).send({ op, method: "POST", path: GRAPHQL_PATH, scope: "all", body });
    return capture.captured;
  };

  if (opts.mode === "dry") {
    const dryCreds: Credentials = {
      host: () => opts.host,
      cookie: () => "",
      csrf: () => "dry-run",
    };
    const req = await buildFor("P0-current", dryCreds);
    if (!req) return { outcome: "refused", class: "refused", refusal: "bad-graphql-body", sent: 0 };
    print("dry run: nothing is sent");
    print(`request: ${req.method} https://${req.host}${req.path}`);
    print(`operation: ${operation} kind=query documentHash=${documentHash}`);
    print(`variables: ${describeVariables(opts.variables)}`);
    print(`headers: ${Object.keys(req.headers).sort().join(",")}`);
    print(`document:\n${opts.documentText.trim()}`);
    return { outcome: "dry", class: "ok", sent: 0 };
  }

  if (!opts.transport) throw new Error("send mode needs a transport");
  const isHalted = async (): Promise<boolean> => opts.store.isHalted();
  if (await isHalted()) {
    print("refused: halted");
    return { outcome: "refused", class: "refused", refusal: "halted", sent: 0 };
  }
  try {
    assertScratchDir(opts.scratchDir, opts.repoRoot);
  } catch {
    print("refused: bad-scratch-dir");
    return { outcome: "refused", class: "refused", refusal: "bad-scratch-dir", sent: 0 };
  }

  const guarded = new GuardedTransport(opts.transport, {
    isHalted,
    clock: opts.clock,
    ...opts.limits,
  });
  // Runtime drops the response when it classifies a failure, so the classifier is wrapped to
  // keep the raw class of the answer for the report without changing what it decides.
  let kind: ResultClass = "ok";
  const runtime = new Runtime({
    transport: guarded,
    credentials: opts.credentials,
    classify: ((res, o) => {
      const bad = classifyResponse(res, o);
      kind = bad ? bad.kind : "ok";
      return bad;
    }) satisfies ClassifyFn,
  });
  const sendOnce = async (): Promise<ApiResult<HttpResponse>> =>
    runtime.send({ op, method: "POST", path: GRAPHQL_PATH, scope: "all", body });

  print(
    `sending: ${operation} documentHash=${documentHash} variables=${describeVariables(opts.variables)}`,
  );
  const first = await sendOnce();
  let refusal: RefusalReason | undefined = guarded.refusals[0];
  if (refusal !== undefined) kind = "refused";
  else if (first.status === "error" && kind === "ok") kind = first.error.kind;
  if (kind === "ok" && hasGraphqlErrors(guarded.last)) kind = "graphqlErrors";

  let ladderNote: string | undefined;
  let answer = guarded.last;
  if (
    opts.identityProbe &&
    refusal === undefined &&
    (kind === "ambiguousForbidden" || kind === "retired")
  ) {
    const ladder = new Ladder({
      transport: statusStamped(guarded, op),
      store: opts.store,
      clock: opts.clock,
      host: opts.host,
    });
    // The bridge cannot see a status code (T0.4), so a 403 class answer is marked as one here for
    // the ladder's trouble test. The class itself came from the library classifier.
    const trigger: HttpResponse = {
      ...(answer ?? {}),
      ...(kind === "ambiguousForbidden" ? { status: 403 } : {}),
    };
    const built = new Map<ProfileId, HttpRequest>();
    for (const profile of ["P0-current", "P1-ios-bridge", "P2-ios-webview"] as const) {
      const req = await buildFor(profile, opts.credentials);
      if (req) built.set(profile, req);
    }
    const result = await ladder.climb({
      operation,
      family: "graphql",
      write: false,
      trigger,
      build: (profile) => {
        const req = built.get(profile);
        if (!req) throw new Error("no request for profile");
        return req;
      },
    });
    ladderNote =
      result.status === "ok"
        ? `ok profile=${result.profile} attempts=${String(ladder.attemptCount)}`
        : result.status === "refused"
          ? `refused reason=${result.reason}`
          : result.status === "stopped"
            ? `stopped reason=${result.reason}`
            : "exhausted";
    refusal = guarded.refusals[0];
    if (result.status === "ok") {
      answer = result.response;
      kind = "ok";
    }
  }

  let scratchFile: string | undefined;
  if (answer !== undefined) scratchFile = writeScratch(opts.scratchDir, operation, answer);
  print(`class: ${kind}`);
  print(describeAnswer(answer));
  print(`requests: ${String(guarded.sentCount)}`);
  if (ladderNote !== undefined) print(`ladder: ${ladderNote}`);
  if (refusal !== undefined) print(`refused: ${refusal}`);
  if (scratchFile !== undefined) print(`raw answer: ${scratchFile} (mode 0600)`);
  return {
    outcome: refusal === undefined ? "sent" : "refused",
    class: kind,
    ...(refusal !== undefined ? { refusal } : {}),
    sent: guarded.sentCount,
    ...(scratchFile !== undefined ? { scratchFile } : {}),
    ...(ladderNote !== undefined ? { ladder: ladderNote } : {}),
  };
}
