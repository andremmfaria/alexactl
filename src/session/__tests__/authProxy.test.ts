import type os from "node:os";
import { expect, jest, test } from "@jest/globals";
import type { AlexaCookie } from "alexa-cookie2";
import {
  resolveLoginAddress,
  startLoginProxy,
  type LoginAddress,
  type NetworkInterfaces,
} from "../authProxy.js";
import { loadConfig } from "../../utils/config.js";

const config = (overrides: Record<string, unknown> = {}) =>
  loadConfig({ env: {}, configFile: "/nonexistent/config.json", overrides });

const LOOP: LoginAddress = { proxyOwnIp: "127.0.0.1", listenBind: "127.0.0.1", lan: false };

const nic = (address: string, internal = false, family = "IPv4") =>
  ({ address, internal, family }) as os.NetworkInterfaceInfo;
const interfaces: NetworkInterfaces = () => ({
  lo: [nic("127.0.0.1", true), nic("::1", true, "IPv6")],
  eth0: [nic("fe80::1", false, "IPv6"), nic("169.254.7.7"), nic("192.168.1.5"), nic("10.0.0.7")],
});

test("proxy is forced proxyOnly and resolves once a csrf result arrives", async () => {
  let seen: Record<string, unknown> = {};
  let stopped = 0;
  const lib: AlexaCookie = {
    generateAlexaCookie(opts, cb) {
      seen = opts;
      cb("open this URL");
      cb(undefined, { csrf: "x", cookie: "y" });
    },
    stopProxyServer: () => void stopped++,
  };
  const result = await startLoginProxy(await config(), LOOP, { alexaCookie: lib });
  expect(result.csrf).toBe("x");
  expect(seen["proxyOnly"]).toBe(true);
  expect(seen).not.toHaveProperty("email");
  expect(seen).not.toHaveProperty("password");
  expect(stopped).toBe(1);
});

test("proxy stops and rejects with a clear error when no sign-in completes in time", async () => {
  jest.useFakeTimers();
  try {
    let stopped = 0;
    const lib: AlexaCookie = {
      generateAlexaCookie: (_o, cb) => cb("open this URL"),
      stopProxyServer: () => void stopped++,
    };
    const pending = startLoginProxy(await config({ proxyTimeoutMs: 5000 }), LOOP, {
      alexaCookie: lib,
    });
    const assertion = expect(pending).rejects.toThrow(/Login timed out after 5 seconds/);
    await jest.advanceTimersByTimeAsync(5000);
    await assertion;
    expect(stopped).toBe(1);
  } finally {
    jest.useRealTimers();
  }
});

test("a completed sign-in cancels the deadline", async () => {
  jest.useFakeTimers();
  try {
    let stopped = 0;
    const lib: AlexaCookie = {
      generateAlexaCookie: (_o, cb) => cb(undefined, { csrf: "x", cookie: "y" }),
      stopProxyServer: () => void stopped++,
    };
    await startLoginProxy(await config({ proxyTimeoutMs: 5000 }), LOOP, { alexaCookie: lib });
    expect(jest.getTimerCount()).toBe(0);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(stopped).toBe(1);
  } finally {
    jest.useRealTimers();
  }
});

test("a CAPTCHA failure rejects and is never retried or bypassed", async () => {
  const lib: AlexaCookie = {
    generateAlexaCookie: (_o, cb) => cb(new Error("CAPTCHA required")),
    stopProxyServer: () => undefined,
  };
  await expect(startLoginProxy(await config(), LOOP, { alexaCookie: lib })).rejects.toThrow(
    /CAPTCHA/,
  );
});

test("default passes loopback as both the bind address and proxyOwnIp", async () => {
  let seen: Record<string, unknown> = {};
  const lib: AlexaCookie = {
    generateAlexaCookie(opts, cb) {
      seen = opts;
      cb(undefined, { csrf: "x", cookie: "y" });
    },
    stopProxyServer: () => undefined,
  };
  await startLoginProxy(await config(), LOOP, { alexaCookie: lib });
  expect(seen["proxyListenBind"]).toBe("127.0.0.1");
  expect(seen["proxyOwnIp"]).toBe("127.0.0.1");
});

test("proxyOwnIp and listenBind pass through unchanged", async () => {
  let seen: Record<string, unknown> = {};
  const lib: AlexaCookie = {
    generateAlexaCookie(opts, cb) {
      seen = opts;
      cb(undefined, { csrf: "x", cookie: "y" });
    },
    stopProxyServer: () => undefined,
  };
  await startLoginProxy(
    await config(),
    { proxyOwnIp: "192.168.1.5", listenBind: "192.168.1.5", lan: true },
    { alexaCookie: lib },
  );
  expect(seen["proxyListenBind"]).toBe("192.168.1.5");
  expect(seen["proxyOwnIp"]).toBe("192.168.1.5");
});

test("startLoginProxy refuses unsafe or inconsistent addresses even with --lan", async () => {
  let started = 0;
  const lib: AlexaCookie = {
    generateAlexaCookie: () => void started++,
    stopProxyServer: () => undefined,
  };
  const bad: LoginAddress[] = [
    { proxyOwnIp: "0.0.0.0", listenBind: "0.0.0.0", lan: true },
    { proxyOwnIp: "255.255.255.255", listenBind: "255.255.255.255", lan: true },
    { proxyOwnIp: "224.0.0.1", listenBind: "224.0.0.1", lan: true },
    { proxyOwnIp: "239.255.255.250", listenBind: "239.255.255.250", lan: true },
    { proxyOwnIp: "::", listenBind: "::", lan: true },
    { proxyOwnIp: "localhost", listenBind: "localhost", lan: false },
    { proxyOwnIp: "127.0.0.1", listenBind: "127.0.0.2", lan: false },
    { proxyOwnIp: "192.168.1.5", listenBind: "127.0.0.1", lan: true },
    { proxyOwnIp: "127.0.0.1", listenBind: "0.0.0.0", lan: false },
  ];
  for (const address of bad) {
    await expect(startLoginProxy(await config(), address, { alexaCookie: lib })).rejects.toThrow(
      /login proxy/,
    );
  }
  expect(started).toBe(0);
});

test("startLoginProxy refuses a non loopback address without lan", async () => {
  const lib: AlexaCookie = {
    generateAlexaCookie: () => undefined,
    stopProxyServer: () => undefined,
  };
  await expect(
    startLoginProxy(
      await config(),
      { proxyOwnIp: "192.168.1.5", listenBind: "192.168.1.5", lan: false },
      { alexaCookie: lib },
    ),
  ).rejects.toThrow(/without --lan/);
});

test("a null server from a listen error rejects naming the port and the cause", async () => {
  const lib: AlexaCookie = {
    generateAlexaCookie(opts, cb) {
      const logger = opts["logger"] as (line: string) => void;
      logger("Alexa-Cookie: Proxy-Server Error: Error: listen EADDRINUSE: address already in use");
      cb(new Error("Proxy Server could not be initialized. Check Logs."));
    },
    stopProxyServer: () => undefined,
  };
  const failure = startLoginProxy(await config({ proxyPort: 3351 }), LOOP, { alexaCookie: lib });
  await expect(failure).rejects.toThrow(/127\.0\.0\.1:3351 \(EADDRINUSE\)/);
  await expect(failure).rejects.toThrow(/port 3351/);
});

test("a request line that merely contains the listen phrase is ignored", async () => {
  const lib: AlexaCookie = {
    generateAlexaCookie(opts, cb) {
      const logger = opts["logger"] as (line: string) => void;
      logger('Alexa-Cookie: Router: /x?Proxy-Server Error: SENTINEL-COOKIE / GET / {"cookie":"s"}');
      logger("Alexa-Cookie: Proxy-Server Error: Error: listen EADDRINUSE with SENTINEL-TEXT");
      cb(new Error("Proxy Server could not be initialized. Check Logs."));
    },
    stopProxyServer: () => undefined,
  };
  const err = await startLoginProxy(await config(), LOOP, { alexaCookie: lib }).catch(
    (e: unknown) => e,
  );
  expect((err as Error).message).toMatch(/\(EADDRINUSE\)/);
  expect((err as Error).message).not.toContain("SENTINEL");
});

test("default resolves to loopback and prints no LAN address", () => {
  expect(resolveLoginAddress({ proxyOwnIp: null }, interfaces)).toEqual({
    proxyOwnIp: "127.0.0.1",
    listenBind: "127.0.0.1",
    lan: false,
  });
});

test("--lan with no proxyOwnIp picks the first non internal, non link local address", () => {
  expect(resolveLoginAddress({ proxyOwnIp: null, lan: true }, interfaces)).toEqual({
    proxyOwnIp: "192.168.1.5",
    listenBind: "192.168.1.5",
    lan: true,
  });
});

test("--lan with a proxyOwnIp that is a host address binds exactly that address", () => {
  const address = resolveLoginAddress({ proxyOwnIp: "10.0.0.7", lan: true }, interfaces);
  expect(address).toEqual({ proxyOwnIp: "10.0.0.7", listenBind: "10.0.0.7", lan: true });
});

test("--lan with a proxyOwnIp that is not a host address errors naming it", () => {
  expect(() => resolveLoginAddress({ proxyOwnIp: "10.9.9.9", lan: true }, interfaces)).toThrow(
    /10\.9\.9\.9 is not an address of this host/,
  );
  expect(() => resolveLoginAddress({ proxyOwnIp: "0.0.0.0", lan: true }, interfaces)).toThrow(
    /not an address of this host/,
  );
});

test("--lan with no usable address errors", () => {
  const onlyLoopback: NetworkInterfaces = () => ({ lo: [nic("127.0.0.1", true)] });
  expect(() => resolveLoginAddress({ proxyOwnIp: null, lan: true }, onlyLoopback)).toThrow(
    /no non loopback IPv4 address/,
  );
});

test("a non loopback proxyOwnIp without --lan errors naming --lan", () => {
  expect(() => resolveLoginAddress({ proxyOwnIp: "192.168.1.5" }, interfaces)).toThrow(
    "proxyOwnIp is not a loopback address; add --lan to listen on the network",
  );
});

test("any 127.0.0.0/8 proxyOwnIp is loopback", () => {
  expect(resolveLoginAddress({ proxyOwnIp: "127.0.0.2" }, interfaces).listenBind).toBe("127.0.0.2");
});

test("IPv6 and hostname proxyOwnIp are rejected, with or without --lan", () => {
  for (const bad of [
    "::1",
    "[::1]",
    "localhost",
    "alexa.local",
    "127.0.0",
    "300.1.1.1",
    "010.0.0.1",
  ]) {
    expect(() => resolveLoginAddress({ proxyOwnIp: bad }, interfaces)).toThrow(
      /not an IPv4 address literal/,
    );
    expect(() => resolveLoginAddress({ proxyOwnIp: bad, lan: true }, interfaces)).toThrow(
      /not an IPv4 address literal/,
    );
  }
});
