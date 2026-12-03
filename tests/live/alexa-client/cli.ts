import { parseArgs } from "node:util";
import path from "node:path";
import type { Credentials, HttpTransport } from "@andremmfaria/alexa-client";
import type { Clock, IdentityStore } from "../../../lib/alexa-client/src/identity/index.js";
import { documentTable } from "./documents.js";
import { runHarness } from "./harness.js";

// Argument handling of the opt in live read harness (plan T5.0). Nothing is sent unless
// ALEXACTL_LIVE_CLIENT=1 and --send are both given. The session, the transport and the store
// arrive through `LiveWiring`, so tests inject fakes and the default entry (real.ts) is the only
// place that touches a session.

export const USAGE = `usage: npm run test:live:client -- --doc <operation> [--vars '<json>'] (--dry | --send) [--identity-probe]

  --doc <name>        a generated operation document, by operation name; only a query is ever sent
  --vars '<json>'     variables as a JSON object (ids), for example '{"endpointId":"..."}'
  --dry               list the request, send nothing (needs no session)
  --send              send it; needs ALEXACTL_LIVE_CLIENT=1 and refuses when CI is set
  --identity-probe    on a 403 or HTML answer, try the D6 identity ladder (needs OG-LADDER)
  --list              list the available document names

Reads only: at most 60 requests per run, 600 ms apart. A live-halt file in the config directory
stops every run. The raw answer is written to a 0600 file in live-scratch under the config
directory; stdout shows classes and counts only.
`;

export interface LiveWiring {
  readonly transport: HttpTransport;
  readonly credentials: Credentials;
  readonly host: string;
  readonly store: IdentityStore;
  readonly scratchDir: string;
}

export interface CliIo {
  readonly env: NodeJS.ProcessEnv;
  readonly print: (line: string) => void;
  readonly clock: Clock;
  readonly repoRoot: string;
  /** Opens the session. Only called for --send, after every opt in gate has passed. */
  readonly connect: () => Promise<LiveWiring>;
  /** Host shown in a dry listing, no session needed. */
  readonly dryHost: string;
  /** Used for the offline pieces of --dry. */
  readonly dryStore: IdentityStore;
}

export async function main(argv: readonly string[], io: CliIo): Promise<number> {
  let values;
  try {
    ({ values } = parseArgs({
      args: [...argv],
      options: {
        doc: { type: "string" },
        vars: { type: "string" },
        dry: { type: "boolean" },
        send: { type: "boolean" },
        "identity-probe": { type: "boolean" },
        list: { type: "boolean" },
        help: { type: "boolean" },
      },
      strict: true,
    }));
  } catch {
    io.print(USAGE);
    return 2;
  }
  const table = documentTable();
  if (values.list === true) {
    io.print([...table.keys()].sort().join("\n"));
    return 0;
  }
  if (values.dry === true && values.send === true) {
    io.print("choose --dry or --send, not both");
    return 2;
  }
  if (values.help === true || (values.dry !== true && values.send !== true)) {
    io.print(USAGE);
    return 0;
  }
  if (values.send === true && io.env["ALEXACTL_LIVE_CLIENT"] !== "1") {
    io.print("skipped: set ALEXACTL_LIVE_CLIENT=1 to allow a live send.");
    io.print(USAGE);
    return 0;
  }
  if (values.send === true && (io.env["CI"] ?? "") !== "") {
    io.print("refused: CI is set.");
    return 2;
  }
  const name = values.doc;
  const text = name === undefined ? undefined : table.get(name);
  if (name === undefined || text === undefined) {
    io.print("unknown or missing --doc; use --list for the names.");
    return 2;
  }
  let variables: Record<string, unknown> = {};
  if (values.vars !== undefined) {
    try {
      const parsed: unknown = JSON.parse(values.vars);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
      variables = parsed as Record<string, unknown>;
    } catch {
      io.print("--vars must be a JSON object.");
      return 2;
    }
  }
  const identityProbe = values["identity-probe"] === true;

  if (values.dry === true) {
    const result = await runHarness({
      mode: "dry",
      documentName: name,
      documentText: text,
      variables,
      identityProbe,
      host: io.dryHost,
      credentials: { host: () => io.dryHost, cookie: () => "", csrf: () => "dry-run" },
      store: io.dryStore,
      clock: io.clock,
      scratchDir: path.join(io.repoRoot, "unused"),
      repoRoot: io.repoRoot,
      print: io.print,
    });
    return result.outcome === "refused" ? 1 : 0;
  }

  const wiring = await io.connect();
  const result = await runHarness({
    mode: "send",
    documentName: name,
    documentText: text,
    variables,
    identityProbe,
    host: wiring.host,
    transport: wiring.transport,
    credentials: wiring.credentials,
    store: wiring.store,
    clock: io.clock,
    scratchDir: wiring.scratchDir,
    repoRoot: io.repoRoot,
    print: io.print,
  });
  return result.outcome === "refused" ? 1 : 0;
}
