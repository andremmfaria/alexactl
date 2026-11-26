import os from "node:os";
import type { AlexaCookie, AlexaCookieResult } from "alexa-cookie2";
import type { Config } from "../utils/config.js";
import { AlexaError } from "../utils/errors.js";

export interface LanAddress {
  iface: string;
  address: string;
}

// Finds LAN-reachable IPv4 addresses so `alexactl login` can print an exact URL the user can
// open from another device, instead of a localhost link that only works on this host.
export function listLanAddresses(): LanAddress[] {
  const out: LanAddress[] = [];
  for (const [iface, addrs] of Object.entries(os.networkInterfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === "IPv4" && !addr.internal) out.push({ iface, address: addr.address });
    }
  }
  return out;
}

export interface LoginProxyDeps {
  alexaCookie?: AlexaCookie;
  onReady?: () => void;
}

async function resolveCookieLib(injected?: AlexaCookie): Promise<AlexaCookie> {
  if (injected) return injected;
  return (await import("alexa-cookie2")).default;
}

// Runs the alexa-cookie2 login proxy. Never accepts an email or password option: proxyOnly is
// forced so the library cannot attempt the credential based path, only the manual browser flow.
export async function startLoginProxy(
  config: Config,
  deps: LoginProxyDeps = {},
): Promise<AlexaCookieResult> {
  const cookieLib = await resolveCookieLib(deps.alexaCookie);

  return new Promise((resolve, reject) => {
    const proxyConfig = {
      // alexa-cookie2 logs can include request URLs with tokens; keep quiet.
      logger: () => undefined,
      proxyOwnIp: config.proxyOwnIp,
      proxyListenBind: "0.0.0.0",
      proxyPort: config.proxyPort,
      proxyOnly: true,
      setupProxy: true,
      amazonPage: config.amazonPage,
      baseAmazonPage: config.baseAmazonPage,
      acceptLanguage: config.acceptLanguage,
      amazonPageProxyLanguage: config.amazonPageProxyLanguage,
      deviceAppName: config.deviceAppName,
      userAgent: config.userAgent,
    };

    let settled = false;
    cookieLib.generateAlexaCookie(proxyConfig, (err, result) => {
      if (settled) return;
      // The first callback is the "please open this URL" notice, not a real error. Settle only
      // on a usable result or a terminal failure such as CAPTCHA, which is never bypassed.
      if (result && result.csrf) {
        settled = true;
        cookieLib.stopProxyServer();
        resolve(result);
        return;
      }
      if (err && /captcha/i.test(String(err))) {
        settled = true;
        cookieLib.stopProxyServer();
        reject(
          new AlexaError(
            "Amazon presented a CAPTCHA during login. alexactl will not attempt to solve or " +
              'bypass it. Please retry "alexactl login" later, or complete a normal sign-in in ' +
              "the Alexa app first, then retry.",
          ),
        );
      }
    });

    if (deps.onReady) setTimeout(deps.onReady, 500); // give the proxy a moment to bind
  });
}

export async function stopLoginProxy(alexaCookie?: AlexaCookie): Promise<void> {
  (await resolveCookieLib(alexaCookie)).stopProxyServer();
}
