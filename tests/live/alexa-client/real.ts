import fs from "node:fs";
import path from "node:path";
import {
  remoteCredentials,
  RemoteLibTransport,
  type RemoteHttpLike,
} from "../../../src/gateway/client/remoteLibTransport.js";
import { RemoteLibAdapter } from "../../../src/gateway/adapters/remoteLib.js";
import { selectSessionStore } from "../../../src/session/selectStore.js";
import { loadConfig } from "../../../src/utils/config.js";
import { createLogger } from "../../../src/utils/logging.js";
import { resolvePaths } from "../../../src/utils/paths.js";
import { MemoryIdentityStore } from "./memoryIdentityStore.js";
import type { CliIo, LiveWiring } from "./cli.js";

// The only file of the harness that opens a real session. It runs only from `--send` with the
// opt in gates passed (cli.ts), and is never imported by a test.

/** The live-halt marker in the config directory (D12 rule c): the owner's kill switch. */
class HaltFileStore extends MemoryIdentityStore {
  constructor(private readonly haltFile: string) {
    super();
  }
  override isHalted(): Promise<boolean> {
    try {
      fs.lstatSync(this.haltFile);
      return Promise.resolve(true);
    } catch {
      return Promise.resolve(false);
    }
  }
}

export function haltFileFor(configDir: string): string {
  return path.join(configDir, "live-halt");
}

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
    store: new HaltFileStore(haltFileFor(paths.configDir)),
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
