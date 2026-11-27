import type { Config } from "../../utils/config.js";
import { listLanAddresses, startLoginProxy, type LoginProxyDeps } from "../../session/authProxy.js";
import type { SessionStore } from "../../session/sessionStore.js";
import type { Renderer } from "../render.js";

export interface LoginContext {
  config: Config;
  store: SessionStore;
  render: Renderer;
}

// Starts the alexa-cookie2 proxy, prints the exact URL to open, and waits for the human to sign in
// in their own browser. This module never sees an email, password or OTP.
export async function login({ config, store, render }: LoginContext, deps: LoginProxyDeps = {}) {
  console.log("login ctx", Object.keys(config));
  const addresses = listLanAddresses();
  const primary = config.proxyOwnIp || addresses[0]?.address || "127.0.0.1";
  const url = `http://${primary}:${config.proxyPort}/`;

  render.line(`Open this URL in a browser on your LAN and sign in to Amazon: ${url}`);
  render.line("alexactl will wait here until sign-in completes (or you Ctrl+C).");

  const result = await startLoginProxy({ ...config, proxyOwnIp: primary }, deps);
  const saved = await store.save({ ...result, region: config.region });

  render.print({ applied: true, url, capturedAt: saved.capturedAt }, (data, line) =>
    line(`Login captured and stored at ${data.capturedAt}.`),
  );
  return { applied: true, url };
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
