import type os from "node:os";
import { expect, test } from "@jest/globals";
import type { AlexaCookie } from "alexa-cookie2";
import { createLazySessionStore } from "../../../session/lazySessionStore.js";
import { createSessionStore } from "../../../session/sessionStore.js";
import { createRenderer } from "../../render.js";
import { login, loginCheck, loginWithSession } from "../login.js";
import { loadConfig } from "../../../utils/config.js";

const render = createRenderer({ json: true, write: () => undefined });
const storeWith = (value: string | null) =>
  createSessionStore(
    "alexactl/session",
    {
      passShow: async () => value,
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
const okLib = (seen: Record<string, unknown>[] = []): AlexaCookie => ({
  generateAlexaCookie: (o, cb) => {
    seen.push(o);
    cb(undefined, { csrf: "x", cookie: "y" });
  },
  stopProxyServer: () => undefined,
});
const interfaces = () => ({
  lo: [{ address: "127.0.0.1", family: "IPv4", internal: true } as os.NetworkInterfaceInfo],
  eth0: [{ address: "192.168.1.5", family: "IPv4", internal: false } as os.NetworkInterfaceInfo],
});

test("login check reports an absent session without reading contents", async () => {
  const result = await loginCheck({ store: storeWith(null), render });
  expect(result.present).toBe(false);
  expect(result).not.toHaveProperty("cookie");
});

test("login check reports a present session with only its capture time", async () => {
  const store = storeWith(
    JSON.stringify({ cookie: "super-secret", capturedAt: "2026-01-01T00:00:00.000Z" }),
  );
  const out: string[] = [];
  const result = await loginCheck({
    store,
    render: createRenderer({ json: true, write: (t) => void out.push(t) }),
  });
  expect(result).toEqual({ present: true, capturedAt: "2026-01-01T00:00:00.000Z" });
  expect(out.join("")).not.toContain("super-secret");
});

test("login records the active region in the stored session", async () => {
  const saved: string[] = [];
  const store = createSessionStore(
    "alexactl/session",
    {
      passShow: async () => null,
      passInsertMultiline: async (_e, content) => void saved.push(content),
    },
    { platform: "linux" },
  );
  const config = await loadConfig({
    env: {},
    configFile: "/nonexistent/config.json",
    overrides: { region: "amazon.com" },
  });
  await login(
    { config, store, render },
    {
      alexaCookie: {
        generateAlexaCookie: (_o, cb) => cb(undefined, { csrf: "x", cookie: "y" }),
        stopProxyServer: () => undefined,
      },
    },
  );
  expect(JSON.parse(saved[0]!)).toMatchObject({ csrf: "x", region: "amazon.com" });
});

test("login defaults to loopback: prints the 127.0.0.1 URL on stdout and warns nothing", async () => {
  const seen: Record<string, unknown>[] = [];
  const out: string[] = [];
  const warned: string[] = [];
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const result = await login(
    {
      config,
      store: storeWith(null),
      render: createRenderer({ json: false, write: (t) => void out.push(t) }),
    },
    { alexaCookie: okLib(seen), interfaces, warn: (t) => void warned.push(t) },
  );
  expect(result.url).toBe("http://127.0.0.1:3350/");
  expect(seen[0]).toMatchObject({ proxyOwnIp: "127.0.0.1", proxyListenBind: "127.0.0.1" });
  const text = out.join("");
  expect(text).toContain("http://127.0.0.1:3350/");
  expect(text).toContain("same host and port; localhost will not work");
  expect(text).not.toContain("on your LAN");
  expect(warned).toEqual([]);
});

test("login prints one stderr line naming the selected backend and location", async () => {
  const warned: string[] = [];
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const lazy = createLazySessionStore(async () => ({
    store: storeWith(null),
    info: { backend: "file", location: "/c/session.enc", reason: "r", legacy: false, notes: [] },
  }));
  await login(
    { config, store: lazy, render },
    { alexaCookie: okLib(), interfaces, warn: (t) => void warned.push(t) },
  );
  expect(warned).toEqual(["alexactl: storing the session in the file backend: /c/session.enc\n"]);
});

test("login --lan binds one address, prints it and warns on stderr only", async () => {
  const seen: Record<string, unknown>[] = [];
  const out: string[] = [];
  const warned: string[] = [];
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const result = await login(
    {
      config,
      store: storeWith(null),
      render: createRenderer({ json: false, write: (t) => void out.push(t) }),
      lan: true,
    },
    { alexaCookie: okLib(seen), interfaces, warn: (t) => void warned.push(t) },
  );
  expect(result.url).toBe("http://192.168.1.5:3350/");
  expect(seen[0]).toMatchObject({ proxyOwnIp: "192.168.1.5", proxyListenBind: "192.168.1.5" });
  expect(warned.join("")).toMatch(/cleartext/);
  expect(warned.join("")).toContain("192.168.1.5");
  expect(out.join("")).not.toMatch(/cleartext/);
});

test("login rejects a non loopback proxyOwnIp without --lan before starting the proxy", async () => {
  const seen: Record<string, unknown>[] = [];
  const config = await loadConfig({
    env: {},
    configFile: "/nonexistent/config.json",
    overrides: { proxyOwnIp: "192.168.1.5" },
  });
  await expect(
    login({ config, store: storeWith(null), render }, { alexaCookie: okLib(seen), interfaces }),
  ).rejects.toThrow(/add --lan/);
  expect(seen).toEqual([]);
});

const COMPLETE = {
  localCookie: "session-id=1; csrf=2",
  refreshToken: "Atnr|SECRET-RT",
  loginCookie: "frc=a; map-md=b",
  macDms: { device_private_key: "SECRET-KEY", adp_token: "SECRET-ADP" },
  region: "amazon.co.uk",
};

function capturingStore() {
  const saved: string[] = [];
  const store = createSessionStore(
    "alexactl/session",
    {
      passShow: async () => null,
      passInsertMultiline: async (_e, content) => void saved.push(content),
    },
    { platform: "linux" },
  );
  return { saved, store };
}

test("login --session-file stores the complete session and prints no secret", async () => {
  const { saved, store } = capturingStore();
  const out: string[] = [];
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  await loginWithSession(
    { config, store, render: createRenderer({ json: false, write: (t) => void out.push(t) }) },
    { file: "/some/session.json" },
    { readFile: () => JSON.stringify(COMPLETE), warn: () => undefined },
  );
  expect(JSON.parse(saved[0]!)).toMatchObject({ ...COMPLETE, region: "amazon.co.uk" });
  expect(out.join("")).toMatch(/imported and stored/);
  expect(out.join("")).not.toContain("SECRET");
});

test("login --session-stdin reads through the stdin reader and stores the session", async () => {
  const { saved, store } = capturingStore();
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  await loginWithSession(
    { config, store, render },
    { stdin: true },
    { readStdin: async () => JSON.stringify(COMPLETE), warn: () => undefined },
  );
  expect(JSON.parse(saved[0]!)).toMatchObject({ refreshToken: "Atnr|SECRET-RT" });
});

test("login --session-stdin without a region in the session stamps the active region", async () => {
  const { saved, store } = capturingStore();
  const noRegion = { ...COMPLETE, region: undefined };
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  await loginWithSession(
    { config, store, render },
    { stdin: true },
    { readStdin: async () => JSON.stringify(noRegion), warn: () => undefined },
  );
  expect(JSON.parse(saved[0]!)).toMatchObject({ region: "amazon.co.uk" });
});

test("login --session-file refuses an incomplete session and stores nothing", async () => {
  const { saved, store } = capturingStore();
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const bare = { ...COMPLETE, macDms: undefined };
  const err = await loginWithSession(
    { config, store, render },
    { file: "f" },
    { readFile: () => JSON.stringify(bare), warn: () => undefined },
  ).catch((e: Error) => e);
  expect((err as Error).message).toMatch(/not complete: missing or invalid macDms/);
  expect((err as Error).message).not.toContain("SECRET");
  expect(saved).toEqual([]);
});

test("login --session-file refuses a session captured for another region", async () => {
  const { saved, store } = capturingStore();
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  await expect(
    loginWithSession(
      { config, store, render },
      { file: "f" },
      {
        readFile: () => JSON.stringify({ ...COMPLETE, region: "amazon.com" }),
        warn: () => undefined,
      },
    ),
  ).rejects.toThrow(/captured for amazon.com .* --region amazon.com/);
  expect(saved).toEqual([]);
});

test("login --session-file names the backend on stderr before reading the input", async () => {
  const order: string[] = [];
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const lazy = createLazySessionStore(async () => ({
    store: storeWith(null),
    info: { backend: "file", location: "/c/session.enc", reason: "r", legacy: false, notes: [] },
  }));
  await loginWithSession(
    { config, store: lazy, render },
    { file: "f" },
    {
      readFile: () => (order.push("read"), JSON.stringify(COMPLETE)),
      warn: (t) => void order.push(t),
    },
  );
  expect(order).toEqual([
    "alexactl: storing the session in the file backend: /c/session.enc\n",
    "read",
  ]);
});
