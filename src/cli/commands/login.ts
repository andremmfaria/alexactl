import type { Config } from "../../utils/config.js";
import {
  resolveLoginAddress,
  startLoginProxy,
  type LoginProxyDeps,
  type NetworkInterfaces,
} from "../../session/authProxy.js";
import { isLazySessionStore } from "../../session/lazySessionStore.js";
import { readSessionFile, readSessionJson } from "../../session/sessionInput.js";
import { parseSessionJson } from "../../session/sessionImport.js";
import type { SessionStore } from "../../session/sessionStore.js";
import { ConfigError } from "../../utils/errors.js";
import type { Renderer } from "../render.js";

export interface LoginContext {
  config: Config;
  store: SessionStore;
  render: Renderer;
  lan?: boolean;
}

export interface LoginDeps extends LoginProxyDeps {
  interfaces?: NetworkInterfaces;
  // Warnings go to stderr so --json output on stdout stays parseable.
  warn?: (text: string) => void;
}

// Starts the alexa-cookie2 proxy, prints the exact URL to open, and waits for the human to sign in
// in their own browser. This module never sees an email, password or OTP.
export async function login({ config, store, render, lan }: LoginContext, deps: LoginDeps = {}) {
  const { interfaces, warn = (text) => void process.stderr.write(text), ...proxyDeps } = deps;
  // Select the backend before the human signs in, so a selection error surfaces first and nobody
  // learns where the session went only from doctor weeks later.
  if (isLazySessionStore(store)) {
    const info = await store.describe();
    warn(`alexactl: storing the session in the ${info.backend} backend: ${info.location}\n`);
  }
  const address = resolveLoginAddress({ proxyOwnIp: config.proxyOwnIp, lan }, interfaces);
  const url = `http://${address.proxyOwnIp}:${config.proxyPort}/`;

  if (address.lan) {
    warn(
      "alexactl: --lan serves the login over plain HTTP; your Amazon password and passcode cross " +
        "the network in cleartext. Your OS firewall may ask to allow incoming connections. " +
        `Only ${address.proxyOwnIp} works as the host (not a hostname, mDNS name or another ` +
        "address of this machine).\n",
    );
    render.line(`Open this URL in a browser on your LAN and sign in to Amazon: ${url}`);
  } else {
    render.line(`Open this URL in a browser on this machine and sign in to Amazon: ${url}`);
    render.line(
      "Use exactly this URL, same host and port; localhost will not work. To sign in from " +
        `another machine, forward the port (ssh -L ${config.proxyPort}:${address.proxyOwnIp}:` +
        `${config.proxyPort} <host>) or rerun with --lan.`,
    );
  }
  render.line("alexactl will wait here until sign-in completes (or you Ctrl+C).");

  const result = await startLoginProxy(config, address, proxyDeps);
  const saved = await store.save({ ...result, region: config.region });

  render.print({ applied: true, url, capturedAt: saved.capturedAt }, (data, line) =>
    line(`Login captured and stored at ${data.capturedAt}.`),
  );
  return { applied: true, url };
}

// Where the session JSON comes from: a file path, or standard input (a hidden prompt on a
// terminal). Never argv: only the path is an argument, never the session itself.
export type SessionSource = { file: string } | { stdin: true };

export interface SessionImportDeps {
  // Replaces the real file and stdin readers in tests.
  readFile?: (file: string) => string;
  readStdin?: () => Promise<string>;
  warn?: (text: string) => void;
}

// Fallback for when the proxy flow cannot run on this machine: imports a complete session captured
// by a login done elsewhere (see "session export"). The JSON is validated and stored like a proxy
// login. Nothing here prints or logs it.
export async function loginWithSession(
  { config, store, render }: Pick<LoginContext, "config" | "store" | "render">,
  source: SessionSource,
  deps: SessionImportDeps = {},
) {
  const { warn = (text) => void process.stderr.write(text) } = deps;
  const readInput = async (): Promise<string> =>
    "file" in source
      ? (deps.readFile ?? ((file: string) => readSessionFile(file)))(source.file)
      : (deps.readStdin ?? (() => readSessionJson()))();
  if (isLazySessionStore(store)) {
    const info = await store.describe();
    warn(`alexactl: storing the session in the ${info.backend} backend: ${info.location}\n`);
  }
  const session = parseSessionJson(await readInput());
  if (session.region !== undefined && session.region !== config.region) {
    throw new ConfigError(
      `The session was captured for ${session.region} but the active region is ${config.region}; ` +
        `nothing was stored. Rerun with --region ${session.region}.`,
    );
  }
  const saved = await store.save({ ...session, region: config.region });
  render.print({ applied: true, capturedAt: saved.capturedAt }, (data, line) =>
    line(`Session imported and stored (captured ${data.capturedAt}).`),
  );
  return { applied: true };
}

// Reports presence and age of the stored session WITHOUT reading or printing its contents.
export async function loginCheck({ store, render }: Pick<LoginContext, "store" | "render">) {
  const session = await store.load();
  if (!session) {
    const result = { present: false };
    render.print(result, (_data, line) => line('No session found. Run "alexactl login".'));
    return result;
  }
  const result = { present: true, capturedAt: session.capturedAt || null };
  render.print(result, (data, line) =>
    line(`Session present (captured ${data.capturedAt || "unknown time"}).`),
  );
  return result;
}
