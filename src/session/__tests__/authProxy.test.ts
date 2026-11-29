import type os from "node:os";
import { expect, test } from "@jest/globals";
import type { AlexaCookie } from "alexa-cookie2";
import { resolveLoginAddress, startLoginProxy, type NetworkInterfaces } from "../authProxy.js";
import { loadConfig } from "../../utils/config.js";

const config = (overrides: Record<string, unknown> = {}) =>
  loadConfig({ env: {}, configFile: "/nonexistent/config.json", overrides });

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
  const result = await startLoginProxy(await config(), { alexaCookie: lib });
  expect(result.csrf).toBe("x");
  expect(seen["proxyOnly"]).toBe(true);
  expect(seen).not.toHaveProperty("email");
  expect(seen).not.toHaveProperty("password");
  expect(stopped).toBe(1);
});

test("a CAPTCHA failure rejects and is never retried or bypassed", async () => {
  const lib: AlexaCookie = {
    generateAlexaCookie: (_o, cb) => cb(new Error("CAPTCHA required")),
    stopProxyServer: () => undefined,
  };
  await expect(startLoginProxy(await config(), { alexaCookie: lib })).rejects.toThrow(/CAPTCHA/);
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
  await startLoginProxy(await config(), { alexaCookie: lib });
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
  await startLoginProxy(await config({ proxyOwnIp: "192.168.1.5" }), {
    alexaCookie: lib,
    listenBind: "192.168.1.5",
  });
  expect(seen["proxyListenBind"]).toBe("192.168.1.5");
  expect(seen["proxyOwnIp"]).toBe("192.168.1.5");
});

test("startLoginProxy refuses to bind 0.0.0.0 or a non IPv4 address", async () => {
  const lib: AlexaCookie = {
    generateAlexaCookie: () => undefined,
    stopProxyServer: () => undefined,
  };
  await expect(
    startLoginProxy(await config(), { alexaCookie: lib, listenBind: "0.0.0.0" }),
  ).rejects.toThrow(/cannot bind/);
  await expect(
    startLoginProxy(await config(), { alexaCookie: lib, listenBind: "::" }),
  ).rejects.toThrow(/cannot bind/);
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
  const failure = startLoginProxy(await config({ proxyPort: 3351 }), { alexaCookie: lib });
  await expect(failure).rejects.toThrow(/127\.0\.0\.1:3351 \(Error: listen EADDRINUSE/);
  await expect(failure).rejects.toThrow(/port 3351/);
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
