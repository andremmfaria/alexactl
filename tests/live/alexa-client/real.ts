import path from "node:path";
import {
  FileIdentityStore,
  remoteCredentials,
  RemoteLibTransport,
  type RemoteHttpLike,
} from "../../../src/gateway/client/index.js";
import { RemoteLibAdapter } from "../../../src/gateway/adapters/remoteLib.js";
import { selectSessionStore } from "../../../src/session/selectStore.js";
import { loadConfig } from "../../../src/utils/config.js";
import { createLogger } from "../../../src/utils/logging.js";
import { resolvePaths } from "../../../src/utils/paths.js";
import { MemoryIdentityStore } from "./memoryIdentityStore.js";
import type { CliIo, LiveWiring } from "./cli.js";

// The only file of the harness that opens a real session. It runs only from `--send` with the
// opt in gates passed (cli.ts), and is never imported by a test.

export async function connectReal(): Promise<LiveWiring> {
  const paths = resolvePaths();
  const config = await loadConfig();
  const selection = await selectSessionStore(config, paths);
  const adapter = await RemoteLibAdapter.connect(config, selection.store, createLogger());
  // The adapter keeps the alexa-remote2 instance private; the bridge needs its httpsGet.
  const remote = (adapter as unknown as { remote?: RemoteHttpLike }).remote;
  if (!remote || typeof remote.httpsGet !== "function") {
    throw new Error("no usable alexa-remote2 instance");
  }
  const host = config.alexaServiceHost;
  const credentials = remoteCredentials(remote, { host });
  return {
    transport: new RemoteLibTransport(remote, credentials),
    credentials,
    host,
    // File backed: live-halt (the owner's kill switch, D12 rule c), approvals, attempt log and
    // verdicts all live in the config directory.
    store: new FileIdentityStore(paths),
    scratchDir: path.join(paths.configDir, "live-scratch"),
  };
}

export function realIo(print: (line: string) => void): CliIo {
  const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));
  return {
    env: process.env,
    print,
    clock: { now: () => Date.now(), sleep },
    repoRoot: process.cwd(),
    connect: connectReal,
    dryHost: "alexa.amazon.co.uk",
    dryStore: new MemoryIdentityStore(),
  };
}
