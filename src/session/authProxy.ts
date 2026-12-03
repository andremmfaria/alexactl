import os from "node:os";
import type { AlexaCookie, AlexaCookieResult } from "alexa-cookie2";
import type { Config } from "../utils/config.js";
import { AlexaError, ConfigError } from "../utils/errors.js";

export const LOOPBACK_IP = "127.0.0.1";

export type NetworkInterfaces = () => NodeJS.Dict<os.NetworkInterfaceInfo[]>;

export interface LanAddress {
  iface: string;
  address: string;
}

function parseIpv4(text: string): number[] | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  const octets: number[] = [];
  for (const part of parts) {
    // No leading zeros: "010" is octal in some parsers, so it is not a literal worth accepting.
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    octets.push(value);
  }
  return octets;
}

function isLoopbackIpv4(octets: number[]): boolean {
  return octets[0] === 127;
}

function listIpv4(interfaces: NetworkInterfaces): (LanAddress & { internal: boolean })[] {
  const out: (LanAddress & { internal: boolean })[] = [];
  for (const [iface, addrs] of Object.entries(interfaces())) {
    for (const addr of addrs ?? []) {
      if (addr.family === "IPv4") {
        out.push({ iface, address: addr.address, internal: addr.internal });
      }
    }
  }
  return out;
}

// Non internal, non link local (169.254.*) IPv4 addresses a second device could reach.
export function listLanAddresses(
  interfaces: NetworkInterfaces = os.networkInterfaces,
): LanAddress[] {
  return listIpv4(interfaces)
    .filter((a) => !a.internal && !a.address.startsWith("169.254."))
    .map(({ iface, address }) => ({ iface, address }));
}

// resolveLoginAddress is the only producer in the code base and startLoginProxy takes nothing
// but this object (no separate bind string), then re-validates it.
export interface LoginAddress {
  // Both are the same string: alexa-cookie2 matches the browser Host header against
  // `${proxyOwnIp}:${proxyPort}` by strict equality, so bind and identity must not differ.
  proxyOwnIp: string;
  listenBind: string;
  lan: boolean;
}

// Decides the one address the login proxy binds and prints. Loopback unless `lan` is set; never
// 0.0.0.0, because a second address of the host would reach the proxy with a Host it rejects.
export function resolveLoginAddress(
  options: { proxyOwnIp: string | null; lan?: boolean | undefined },
  interfaces: NetworkInterfaces = os.networkInterfaces,
): LoginAddress {
  const configured = options.proxyOwnIp;
  if (configured !== null && configured !== "") {
    const octets = parseIpv4(configured);
    if (!octets) {
      throw new ConfigError(
        `proxyOwnIp "${configured}" is not an IPv4 address literal; a hostname or an IPv6 ` +
          "address cannot match the Host header the browser sends to the login proxy",
      );
    }
    if (isLoopbackIpv4(octets)) {
      return { proxyOwnIp: configured, listenBind: configured, lan: false };
    }
    if (!options.lan) {
      throw new ConfigError(
        "proxyOwnIp is not a loopback address; add --lan to listen on the network",
      );
    }
    if (!listIpv4(interfaces).some((a) => a.address === configured)) {
      throw new ConfigError(
        `proxyOwnIp ${configured} is not an address of this host; --lan can only bind an ` +
          "address that belongs to one of its network interfaces",
      );
    }
    return { proxyOwnIp: configured, listenBind: configured, lan: true };
  }
  if (!options.lan) return { proxyOwnIp: LOOPBACK_IP, listenBind: LOOPBACK_IP, lan: false };
  const first = listLanAddresses(interfaces)[0];
  if (!first) {
    throw new ConfigError(
      "--lan found no non loopback IPv4 address on this host; set proxyOwnIp (ALEXACTL_PROXY_OWN_IP)",
    );
  }
  return { proxyOwnIp: first.address, listenBind: first.address, lan: true };
}

export interface LoginProxyDeps {
  alexaCookie?: AlexaCookie;
  onReady?: () => void;
}

// Last line of defence for the bind rules, independent of how the address was built.
function assertBindable(address: LoginAddress): void {
  const { proxyOwnIp, listenBind } = address;
  if (listenBind !== proxyOwnIp) {
    throw new ConfigError(
      "login proxy listen address and proxyOwnIp must be the same string: the Host header is " +
        "matched against proxyOwnIp by strict equality",
    );
  }
  const octets = parseIpv4(listenBind);
  if (!octets) {
    throw new ConfigError(`login proxy cannot bind "${listenBind}"; use one IPv4 host address`);
  }
  const [a, b, c, d] = octets as [number, number, number, number];
  const unspecified = a === 0;
  const broadcast = a === 255 && b === 255 && c === 255 && d === 255;
  const multicast = a >= 224 && a <= 239;
  if (unspecified || broadcast || multicast) {
    throw new ConfigError(`login proxy cannot bind "${listenBind}"; use one IPv4 host address`);
  }
  if (!isLoopbackIpv4(octets) && !address.lan) {
    throw new ConfigError(
      `login proxy cannot bind "${listenBind}" without --lan; only loopback is allowed by default`,
    );
  }
}

const LISTEN_CODES = ["EADDRINUSE", "EADDRNOTAVAIL", "EACCES"];

async function resolveCookieLib(injected?: AlexaCookie): Promise<AlexaCookie> {
  if (injected) return injected;
  return (await import("alexa-cookie2")).default;
}

// Runs the alexa-cookie2 login proxy. Never accepts an email or password option: proxyOnly is
// forced so the library cannot attempt the credential based path, only the manual browser flow.
export async function startLoginProxy(
  config: Config,
  address: LoginAddress,
  deps: LoginProxyDeps = {},
): Promise<AlexaCookieResult> {
  assertBindable(address);
  const { proxyOwnIp, listenBind } = address;
  const cookieLib = await resolveCookieLib(deps.alexaCookie);

  return new Promise((resolve, reject) => {
    // alexa-cookie2 logs can include request URLs with tokens, so everything is dropped except
    // its own listen error line, anchored at the start so a request URL containing the phrase
    // cannot inject text, and reduced to a known error code.
    let listenError = "";
    const logger = (line: unknown) => {
      const match = /^Alexa-Cookie: Proxy-Server Error: (.*)$/.exec(String(line));
      if (match) listenError = LISTEN_CODES.find((code) => match[1]?.includes(code)) ?? "";
    };
    const proxyConfig = {
      logger,
      proxyOwnIp,
      proxyListenBind: listenBind,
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
    // Without a deadline an abandoned login would hold the port and the process forever.
    const deadline = setTimeout(() => {
      if (settled) return;
      settled = true;
      cookieLib.stopProxyServer();
      reject(
        new AlexaError(
          `Login timed out after ${Math.round(config.proxyTimeoutMs / 1000)} seconds without a ` +
            "completed sign-in; the login proxy was stopped.",
          {
            hint: 'Run "alexactl login" again and finish the sign-in sooner, or raise proxyTimeoutMs (ALEXACTL_PROXY_TIMEOUT_MS).',
          },
        ),
      );
    }, config.proxyTimeoutMs);
    cookieLib.generateAlexaCookie(proxyConfig, (err, result) => {
      if (settled) return;
      // The first callback is the "please open this URL" notice, not a real error. Settle only
      // on a usable result or a terminal failure such as CAPTCHA, which is never bypassed.
      if (result && result.csrf) {
        settled = true;
        clearTimeout(deadline);
        cookieLib.stopProxyServer();
        resolve(result);
        return;
      }
      // eslint-disable-next-line @typescript-eslint/no-base-to-string -- err is an Error or a string from alexa-cookie2; only matched against a regex
      if (err && /captcha/i.test(String(err))) {
        settled = true;
        clearTimeout(deadline);
        cookieLib.stopProxyServer();
        reject(
          new AlexaError(
            "Amazon presented a CAPTCHA during login. alexactl will not attempt to solve or " +
              'bypass it. Please retry "alexactl login" later, or complete a normal sign-in in ' +
              "the Alexa app first, then retry.",
          ),
        );
        return;
      }
      // alexa-cookie2 calls back with "could not be initialized" when listen() failed (it
      // received a null server); without this the promise would wait forever.
      // eslint-disable-next-line @typescript-eslint/no-base-to-string -- err is an Error or a string from alexa-cookie2; only matched against a regex
      if (err && /could not be initialized/i.test(String(err))) {
        settled = true;
        clearTimeout(deadline);
        reject(
          new AlexaError(
            `Login proxy could not listen on ${listenBind}:${config.proxyPort}` +
              `${listenError ? ` (${listenError})` : ""}. Another process may already be using ` +
              `port ${config.proxyPort}.`,
            { hint: "Free the port or set proxyPort (ALEXACTL_PROXY_PORT) to a free one." },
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
