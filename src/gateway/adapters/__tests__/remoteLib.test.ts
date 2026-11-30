import { expect, jest, test } from "@jest/globals";
import { RemoteLibAdapter, classifyLibError, type RemoteLike } from "../remoteLib.js";
import {
  AlexaError,
  AmbiguousForbiddenError,
  AuthExpiredError,
  RateLimitedError,
  ResponseShapeError,
  UsageError,
} from "../../../utils/errors.js";
import { createSessionStore } from "../../../session/sessionStore.js";
import { loadConfig } from "../../../utils/config.js";
import { endpointsV2Fixture } from "../../wire/__fixtures__/endpoints.js";
import { graphqlGroupsFixture, legacyGroupsFixture } from "../../wire/__fixtures__/groups.js";
import { createLogger } from "../../../utils/logging.js";
import {
  FORGOTTEN_ID,
  createGroupOk,
  deleteGroupOk,
  forgetEndpointOk,
  graphqlErrorsOn200,
  updateGroupOk,
} from "../../wire/__fixtures__/mutations.js";
import { routineCreated, validateOkWithoutPayload } from "../../wire/__fixtures__/routineDetail.js";
import type { PortableRoutine } from "../../../utils/types.js";
import { parseGraphqlGroups } from "../../wire/groups.js";

type Cb = (err: unknown, result?: unknown) => void;

const portableRoutine = (): PortableRoutine => ({
  name: "Say hi",
  status: "DISABLED",
  triggers: [{ skillId: null, type: "CustomUtterance", payload: { utterance: "hi" } }],
  sequence: {
    kind: "action",
    type: "Alexa.Speak",
    skillId: null,
    operationPayload: { textToSpeak: "hi" },
  },
});

function fakeRemote(overrides: Record<string, unknown> = {}): RemoteLike {
  return {
    init: (_c: unknown, cb: (e?: unknown) => void) => cb(),
    on: () => undefined,
    getDevices: (cb: Cb) =>
      cb(null, {
        devices: [
          { serialNumber: "S1", accountName: "Echo 1", deviceFamily: "ECHO", online: true },
        ],
      }),
    getSmarthomeDevicesV2: (cb: Cb) => cb(null, endpointsV2Fixture),
    getSmarthomeGroups: (cb: Cb) => cb(null, legacyGroupsFixture),
    httpsGet: (path: string, cb: Cb, flags: unknown) =>
      path === "/nexus/v1/graphql"
        ? cb(new Error("no JSON"), "<html>forbidden</html>")
        : cb(null, { path, flags }),
    createNotificationObject: (serial: string, type: string) => ({
      type,
      deviceSerialNumber: serial,
    }),
    ...overrides,
  } as unknown as RemoteLike;
}

test("listDevices maps echo devices and V2 smart home endpoints to the domain shape", async () => {
  const devices = await new RemoteLibAdapter(fakeRemote()).listDevices();
  expect(devices[0]).toMatchObject({
    kind: "echo",
    id: "S1",
    name: "Echo 1",
    type: "ECHO",
    reachability: "online",
    groups: [],
  });
  expect(devices.filter((d) => d.kind === "smarthome")).toHaveLength(3);
});

test("listDevices calls getSmarthomeDevicesV2 and never the nested getSmarthomeDevices", async () => {
  const getSmarthomeDevices = jest.fn();
  const adapter = new RemoteLibAdapter(fakeRemote({ getSmarthomeDevices }));
  await adapter.listDevices();
  expect(getSmarthomeDevices).not.toHaveBeenCalled();
});

test("listDevices fails loudly on a non-array smart home answer instead of returning none", async () => {
  const remote = fakeRemote({
    getSmarthomeDevicesV2: (cb: Cb) => cb(null, { locationDetails: {} }),
  });
  await expect(new RemoteLibAdapter(remote).listDevices()).rejects.toBeInstanceOf(
    ResponseShapeError,
  );
});

test("listGroups reads GraphQL first", async () => {
  const remote = fakeRemote({
    httpsGet: (path: string, cb: Cb, flags: { data: string }) => {
      expect(path).toBe("/nexus/v1/graphql");
      expect(JSON.parse(flags.data).query).toMatch(/listDeviceGroups/);
      cb(null, graphqlGroupsFixture);
    },
  });
  const groups = await new RemoteLibAdapter(remote).listGroups();
  expect(groups.map((g) => g.source)).toEqual(["graphql", "graphql"]);
});

test("listGroups falls back to the legacy phoenix read when GraphQL is refused", async () => {
  expect(await new RemoteLibAdapter(fakeRemote()).listGroups()).toEqual([
    { id: "g1", name: "Kitchen", memberIds: ["a1", "a2"], source: "phoenix-legacy" },
  ]);
});

test("listGroups does not fall back on an auth failure", async () => {
  const getSmarthomeGroups = jest.fn();
  const remote = fakeRemote({
    httpsGet: (_p: string, cb: Cb) => cb(new Error("401 Unauthorized")),
    getSmarthomeGroups,
  });
  await expect(new RemoteLibAdapter(remote).listGroups()).rejects.toBeInstanceOf(AuthExpiredError);
  expect(getSmarthomeGroups).not.toHaveBeenCalled();
});

test("call errors that mention 401 become AuthExpiredError with the login hint", async () => {
  const remote = fakeRemote({
    getSmarthomeDevicesV2: (cb: Cb) => cb(new Error("401 Unauthorized")),
  });
  const err = await new RemoteLibAdapter(remote).listDevices().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AuthExpiredError);
  expect((err as Error).message).toMatch(/alexactl login/);
});

test("a 403 is not blamed on the session", async () => {
  expect(classifyLibError(new Error("403 Forbidden"))).not.toBeInstanceOf(AuthExpiredError);
});

test("a 403 message is ambiguous, never AuthExpired", () => {
  const err = classifyLibError(new Error("403 Forbidden"), undefined, "/api/x");
  expect(err).toBeInstanceOf(AmbiguousForbiddenError);
  expect(err).not.toBeInstanceOf(AuthExpiredError);
});

test("a 'no JSON' failure with an HTML body is ambiguous and names the endpoint", async () => {
  const remote = fakeRemote({
    getSmarthomeDevicesV2: (cb: Cb) =>
      cb(new Error("no JSON"), "<html><body>Forbidden</body></html>"),
  });
  const err = await new RemoteLibAdapter(remote).listDevices().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AmbiguousForbiddenError);
  expect((err as AmbiguousForbiddenError).endpoint).toBe("getSmarthomeDevicesV2");
});

test("raw requests keep the response body so an HTML 403 is detectable", async () => {
  const remote = fakeRemote({
    httpsGet: (_p: string, cb: Cb) => cb(new Error("no JSON"), "<!DOCTYPE html><html></html>"),
  });
  const err = await new RemoteLibAdapter(remote)
    .createGroup("Office", [FORGOTTEN_ID])
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AmbiguousForbiddenError);
  expect((err as AmbiguousForbiddenError).endpoint).toBe("/nexus/v1/graphql");
});

test("a 'no JSON' failure with a non-HTML body stays a plain AlexaError", async () => {
  const remote = fakeRemote({
    getSmarthomeDevicesV2: (cb: Cb) => cb(new Error("no JSON"), "oops"),
  });
  const err = await new RemoteLibAdapter(remote).listDevices().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AlexaError);
  expect(err).not.toBeInstanceOf(AmbiguousForbiddenError);
});

test("429 becomes RateLimitedError", () => {
  expect(classifyLibError("429 Too Many Requests")).toBeInstanceOf(RateLimitedError);
});

test("non-auth errors pass through with their message", async () => {
  const remote = fakeRemote({ getSmarthomeDevicesV2: (cb: Cb) => cb(new Error("network boom")) });
  const err = await new RemoteLibAdapter(remote).listDevices().catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AlexaError);
  expect((err as Error).message).toBe("network boom");
});

test("group writes go through GraphQL only: no phoenix route and no replay", async () => {
  const deleteSmarthomeGroup = jest.fn();
  const seen: Array<{ path: string; flags: Record<string, unknown> }> = [];
  const remote = fakeRemote({
    deleteSmarthomeGroup,
    httpsGet: (path: string, cb: Cb, flags: Record<string, unknown>) => {
      seen.push({ path, flags });
      const body = JSON.parse(flags["data"] as string);
      cb(null, /createDeviceGroup/.test(body.query) ? createGroupOk : deleteGroupOk);
    },
  });
  const adapter = new RemoteLibAdapter(remote);
  await adapter.createGroup("Office", [FORGOTTEN_ID]);
  await adapter.deleteGroup("amzn1.alexa.endpointGroup.1");
  expect(deleteSmarthomeGroup).not.toHaveBeenCalled();
  expect(seen.map((s) => s.path)).toEqual(["/nexus/v1/graphql", "/nexus/v1/graphql"]);
  expect(seen.every((s) => s.flags["isRetry"] === true && s.flags["method"] === "POST")).toBe(true);
  expect(JSON.parse(seen[0]!.flags["data"] as string).variables.in).toEqual({
    friendlyName: "Office",
    memberDeviceIds: [FORGOTTEN_ID],
  });
});

test("setGroupMembers reads the live group through the GraphQL list first", async () => {
  const calls: string[] = [];
  const remote = fakeRemote({
    httpsGet: (_p: string, cb: Cb, flags: Record<string, unknown>) => {
      const query = JSON.parse(flags["data"] as string).query as string;
      calls.push(query.includes("listDeviceGroups") ? "list" : "update");
      cb(null, query.includes("listDeviceGroups") ? graphqlGroupsFixture : updateGroupOk);
    },
  });
  const [first] = parseGraphqlGroups(graphqlGroupsFixture, "x");
  const added = "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000009";
  await new RemoteLibAdapter(remote).setGroupMembers(first!.id, {
    operation: "ADD",
    members: [added],
  });
  expect(calls).toEqual(["list", "update"]);
});

test("saveRoutine validates each action then POSTs without id and PUTs with id on the non-v2 path", async () => {
  const seen: Array<{ path: string; flags: Record<string, unknown> }> = [];
  const remote = fakeRemote({
    httpsGet: (path: string, cb: Cb, flags: Record<string, unknown>) => {
      seen.push({ path, flags });
      if (path.endsWith("/operation/validate")) return cb(null, validateOkWithoutPayload);
      cb(null, routineCreated);
    },
  });
  const adapter = new RemoteLibAdapter(remote);
  const routine = portableRoutine();
  const created = await adapter.saveRoutine({ routine });
  const edited = await adapter.saveRoutine({ id: "amzn1.alexa.automation.x", routine });
  expect(created).toMatchObject({ applied: true, result: { automationId: expect.any(String) } });
  expect(edited).toMatchObject({ result: { automationId: "amzn1.alexa.automation.x" } });
  const writes = seen.filter((s) => !s.path.endsWith("/operation/validate"));
  expect(writes.map((w) => [w.flags["method"], w.path])).toEqual([
    ["POST", "/api/behaviors/automations"],
    ["PUT", "/api/behaviors/automations/amzn1.alexa.automation.x"],
  ]);
  expect(writes.every((w) => w.flags["isRetry"] === true)).toBe(true);
  expect(writes[0]!.flags["headers"]).toMatchObject({ "Routines-Version": "3.0.264101" });
});

test("plan describes experimental requests and nothing for plain writes", () => {
  const adapter = new RemoteLibAdapter(fakeRemote());
  expect(adapter.plan("deleteRoutine", ["r1"])).toMatchObject([
    { method: "DELETE", path: "/api/behaviors/automations/r1", experimental: true },
  ]);
  const save = adapter.plan("saveRoutine", [{ routine: portableRoutine() }]);
  expect(save.map((r) => r.path)).toEqual([
    "/api/behaviors/operation/validate",
    "/api/behaviors/automations",
  ]);
  expect(adapter.plan("renameDevice", ["d", "n"])).toEqual([]);
});

test("forgetEndpoint goes through the GraphQL transport, never the phoenix delete, and is not replayed", async () => {
  const deleteSmarthomeDevice = jest.fn();
  const seen: Array<{ path: string; flags: Record<string, unknown> }> = [];
  const remote = fakeRemote({
    deleteSmarthomeDevice,
    httpsGet: (path: string, cb: Cb, flags: Record<string, unknown>) => {
      seen.push({ path, flags });
      cb(null, forgetEndpointOk);
    },
  });
  const outcome = await new RemoteLibAdapter(remote).forgetEndpoint(FORGOTTEN_ID);
  expect(outcome).toEqual({ applied: true, result: undefined });
  expect(deleteSmarthomeDevice).not.toHaveBeenCalled();
  expect(seen).toHaveLength(1);
  expect(seen[0]!.path).toBe("/nexus/v1/graphql");
  expect(seen[0]!.flags).toMatchObject({ method: "POST", timeout: 30000, isRetry: true });
  expect(JSON.parse(seen[0]!.flags["data"] as string).variables).toEqual({
    input: { endpointId: FORGOTTEN_ID },
  });
});

test("forgetEndpoint surfaces an HTML 403 as ambiguous and a GraphQL error on 200 as a shape error", async () => {
  const html = fakeRemote({
    httpsGet: (_p: string, cb: Cb) => cb(new Error("no JSON"), "<html>forbidden</html>"),
  });
  await expect(new RemoteLibAdapter(html).forgetEndpoint(FORGOTTEN_ID)).rejects.toBeInstanceOf(
    AmbiguousForbiddenError,
  );
  const errors = fakeRemote({ httpsGet: (_p: string, cb: Cb) => cb(null, graphqlErrorsOn200) });
  await expect(new RemoteLibAdapter(errors).forgetEndpoint(FORGOTTEN_ID)).rejects.toBeInstanceOf(
    ResponseShapeError,
  );
});

test("deregisterDevice sends the deleteDevice request with the given type code, once, and plans the same", async () => {
  const seen: Array<{ path: string; flags: Record<string, unknown> }> = [];
  const remote = fakeRemote({
    httpsGet: (path: string, cb: Cb, flags: Record<string, unknown>) => {
      seen.push({ path, flags });
      cb(null, {});
    },
  });
  const adapter = new RemoteLibAdapter(remote);
  await expect(adapter.deregisterDevice("S 1", "A3S5BH2HU6VAYF")).resolves.toEqual({
    applied: true,
    result: undefined,
  });
  expect(seen).toHaveLength(1);
  expect(seen[0]!.path).toBe("/api/devices/device/S%201?deviceType=A3S5BH2HU6VAYF");
  expect(seen[0]!.flags).toMatchObject({ method: "DELETE", isRetry: true });
  expect(JSON.parse(seen[0]!.flags["data"] as string)).toEqual({ deviceType: "A3S5BH2HU6VAYF" });
  expect(adapter.plan("deregisterDevice", ["S 1", "A3S5BH2HU6VAYF"])).toEqual([
    {
      method: "DELETE",
      path: "/api/devices/device/S%201?deviceType=A3S5BH2HU6VAYF",
      data: JSON.stringify({ deviceType: "A3S5BH2HU6VAYF" }),
      experimental: true,
    },
  ]);
  await expect(adapter.deregisterDevice("", "T")).rejects.toBeInstanceOf(UsageError);
  await expect(adapter.deregisterDevice("S1", " ")).rejects.toBeInstanceOf(UsageError);
});

test("speak maps announce to the announcement sequence command", async () => {
  const sendSequenceCommand = jest.fn((...args: unknown[]) =>
    (args[args.length - 1] as Cb)(null, {}),
  );
  const adapter = new RemoteLibAdapter(fakeRemote({ sendSequenceCommand }));
  await adapter.speak("S1", "hi", "announce");
  await adapter.setDoNotDisturb("S1", true);
  expect(sendSequenceCommand.mock.calls[0]!.slice(0, 3)).toEqual(["S1", "announcement", "hi"]);
  expect(sendSequenceCommand.mock.calls[1]!.slice(0, 3)).toEqual([
    "S1",
    "deviceDoNotDisturb",
    true,
  ]);
});

test("triggerRoutine resolves the raw routine and executes it on the device", async () => {
  const execute = jest.fn((...args: unknown[]) => (args[args.length - 1] as Cb)(null, {}));
  const remote = fakeRemote({
    getAutomationRoutines: (cb: Cb) => cb(null, [{ automationId: "r1", name: "Good Morning" }]),
    executeAutomationRoutine: execute,
  });
  await new RemoteLibAdapter(remote).triggerRoutine("r1", "S1");
  expect(execute.mock.calls[0]!.slice(0, 2)).toEqual([
    "S1",
    { automationId: "r1", name: "Good Morning" },
  ]);
});

test("triggerRoutine rejects an unknown routine with a UsageError", async () => {
  const remote = fakeRemote({ getAutomationRoutines: (cb: Cb) => cb(null, []) });
  await expect(new RemoteLibAdapter(remote).triggerRoutine("nope", "S1")).rejects.toBeInstanceOf(
    UsageError,
  );
});

test("createNotification builds synchronously then persists; unknown device is a UsageError", async () => {
  const setNotification = jest.fn((...args: unknown[]) =>
    (args[args.length - 1] as Cb)(null, { ok: true }),
  );
  const adapter = new RemoteLibAdapter(fakeRemote({ setNotification }));
  const draft = { deviceSerialOrName: "S1", type: "Alarm", label: "Wake up", value: 123 } as const;
  await expect(adapter.createNotification(draft)).resolves.toEqual({
    applied: true,
    result: { ok: true },
  });
  expect((setNotification.mock.calls[0]![0] as { type: string }).type).toBe("Alarm");

  const ghost = new RemoteLibAdapter(fakeRemote({ createNotificationObject: () => null }));
  await expect(ghost.createNotification({ ...draft, deviceSerialOrName: "ghost" })).rejects.toThrow(
    /Unknown device/,
  );
});

test("deleteNotification finds by id, deletes the raw object, and errors when missing", async () => {
  const del = jest.fn((...args: unknown[]) => (args[args.length - 1] as Cb)(null, {}));
  const remote = fakeRemote({
    getNotifications: (cb: Cb) => cb(null, [{ id: "n1", type: "Alarm" }]),
    deleteNotification: del,
  });
  const adapter = new RemoteLibAdapter(remote);
  await adapter.deleteNotification("n1");
  expect((del.mock.calls[0]![0] as { id: string }).id).toBe("n1");
  await expect(adapter.deleteNotification("zzz")).rejects.toThrow(/No alarm\/timer\/reminder/);
});

test("connect: no stored session is AuthExpiredError", async () => {
  const store = createSessionStore(
    "alexactl/session",
    {
      passShow: async () => null,
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const logger = createLogger({ level: "silent" });
  await expect(
    RemoteLibAdapter.connect(config, store, logger, class {} as never),
  ).rejects.toBeInstanceOf(AuthExpiredError);
});

test("connect: the Agent User-Agent postfix and login UA reach alexa-remote2 init", async () => {
  const store = createSessionStore(
    "alexactl/session",
    {
      passShow: async () => JSON.stringify({ cookie: "c" }),
      passInsertMultiline: async () => undefined,
    },
    { platform: "linux" },
  );
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  let seen: Record<string, unknown> = {};
  class Spy {
    init(c: Record<string, unknown>, cb: (e?: unknown) => void) {
      seen = c;
      cb();
    }
    on() {
      return undefined;
    }
  }
  await RemoteLibAdapter.connect(config, store, createLogger({ level: "silent" }), Spy as never);
  expect(seen["apiUserAgentPostfix"]).toBe("Agent/alexactl");
  expect(seen["userAgent"]).toBe("Agent/alexactl");
  expect(seen["amazonPage"]).toBe(config.amazonPage);

  const custom = await loadConfig({
    env: { ALEXACTL_API_USER_AGENT_POSTFIX: "Agent/other" },
    configFile: "/nonexistent/config.json",
  });
  await RemoteLibAdapter.connect(custom, store, createLogger({ level: "silent" }), Spy as never);
  expect(seen["apiUserAgentPostfix"]).toBe("Agent/other");
});

// What alexa-remote2 8.1.1 emits as the third "cookie" argument: macDms, NOT a session.
const macDmsArg = { adp_token: "adp", device_private_key: "key" };
// A complete refreshed registration, as found in remote.cookieData.
const fresh = {
  localCookie: "new-cookie",
  refreshToken: "new",
  loginCookie: "login-cookie",
  csrf: "new-csrf",
  macDms: macDmsArg,
  tokenDate: 2,
};

test("connect: init error is AuthExpiredError and a cookie refresh is persisted", async () => {
  const saved: string[] = [];
  const store = createSessionStore(
    "alexactl/session",
    {
      passShow: async () => JSON.stringify({ cookie: "c" }),
      passInsertMultiline: async (_e, content) => void saved.push(content),
    },
    { platform: "linux" },
  );
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const logger = createLogger({ level: "silent" });

  let listener: ((...a: unknown[]) => void) | undefined;
  class Ok {
    cookieData: object | undefined;
    init(_c: unknown, cb: (e?: unknown) => void) {
      this.cookieData = fresh;
      cb();
    }
    on(_e: string, l: typeof listener) {
      listener = l;
    }
  }
  const adapter = await RemoteLibAdapter.connect(config, store, logger, Ok as never);
  listener!("c", "s", macDmsArg);
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(saved).toHaveLength(1);
  expect(JSON.parse(saved[0]!).refreshToken).toBe("new");

  class Bad {
    init(_c: unknown, cb: (e?: unknown) => void) {
      cb(new Error("login failed: csrf"));
    }
    on() {
      return undefined;
    }
  }
  await expect(
    RemoteLibAdapter.connect(config, store, logger, Bad as never),
  ).rejects.toBeInstanceOf(AuthExpiredError);
});

function spyRemote() {
  const state: {
    listener?: (...a: unknown[]) => void;
    initConfig?: Record<string, unknown>;
    cookieData?: object;
  } = { cookieData: fresh };
  class Spy {
    cookieData: object | undefined;
    init(c: Record<string, unknown>, cb: (e?: unknown) => void) {
      state.initConfig = c;
      this.cookieData = state.cookieData;
      cb();
    }
    on(_e: string, l: (...a: unknown[]) => void) {
      state.listener = l;
    }
  }
  return { Spy, state };
}

const storeFor = (
  stored: object,
  insert: (e: string, c: string) => Promise<void> = async () => undefined,
) =>
  createSessionStore(
    "alexactl/session",
    {
      passShow: async () => JSON.stringify(stored),
      passInsertMultiline: insert,
    },
    { platform: "linux" },
  );

test("connect refuses a session captured for another region", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const { Spy } = spyRemote();
  const err = await RemoteLibAdapter.connect(
    config,
    storeFor({ cookie: "c", region: "amazon.com" }),
    createLogger({ level: "silent" }),
    Spy as never,
  ).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(AlexaError);
  expect((err as AlexaError).code).toBe("CONFIG");
  expect((err as Error).message).toMatch(/amazon\.com.*amazon\.co\.uk/);
  expect((err as AlexaError).hint).toMatch(/--region amazon\.com/);
});

test("connect accepts a matching region and carries it into refreshed sessions", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const saved: string[] = [];
  const { Spy, state } = spyRemote();
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor({ cookie: "c", region: "amazon.co.uk" }, async (_e, c) => void saved.push(c)),
    createLogger({ level: "silent" }),
    Spy as never,
  );
  state.listener!("c", "s", macDmsArg);
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(JSON.parse(saved[0]!)).toMatchObject({ refreshToken: "new", region: "amazon.co.uk" });
});

test("a cookie refresh saves cookieData (not the emitted macDms) once per burst of emits", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const saved: string[] = [];
  const { Spy, state } = spyRemote();
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor(
      { localCookie: "old", refreshToken: "old-rt", region: "amazon.co.uk" },
      async (_e, c) => void saved.push(c),
    ),
    createLogger({ level: "silent" }),
    Spy as never,
  );
  state.listener!("c", "csrf", macDmsArg);
  state.listener!("c", "csrf", macDmsArg);
  state.listener!("c", "csrf", macDmsArg);
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(saved).toHaveLength(1);
  const session = JSON.parse(saved[0]!) as Record<string, unknown>;
  expect(session).toMatchObject({
    localCookie: "new-cookie",
    refreshToken: "new",
    loginCookie: "login-cookie",
    region: "amazon.co.uk",
  });
  expect(session).not.toEqual(expect.objectContaining(macDmsArg));
  expect(session["adp_token"]).toBeUndefined();
});

test("a cookie emitted while init runs is persisted (listener is attached before init)", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const saved: string[] = [];
  let listener: ((...a: unknown[]) => void) | undefined;
  class Emitting {
    cookieData: object | undefined;
    on(_e: string, l: (...a: unknown[]) => void) {
      listener = l;
    }
    init(_c: unknown, cb: (e?: unknown) => void) {
      this.cookieData = fresh;
      listener?.("c", "csrf", macDmsArg);
      cb();
    }
  }
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor({ cookie: "c" }, async (_e, c) => void saved.push(c)),
    createLogger({ level: "silent" }),
    Emitting as never,
  );
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(saved).toHaveLength(1);
});

test("an incomplete cookieData is never persisted", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  for (const partial of [
    undefined,
    { localCookie: "x", refreshToken: "y" },
    { localCookie: "x", loginCookie: "z" },
    { refreshToken: "y", loginCookie: "z" },
  ]) {
    const saved: string[] = [];
    const { Spy, state } = spyRemote();
    state.cookieData = partial;
    const adapter = await RemoteLibAdapter.connect(
      config,
      storeFor({ cookie: "c" }, async (_e, c) => void saved.push(c)),
      createLogger({ level: "silent" }),
      Spy as never,
    );
    state.listener!("c", "s", macDmsArg);
    expect(await adapter.flushSessionSaves()).toEqual([]);
    expect(saved).toEqual([]);
  }
});

test("connect passes the stored macDms to init so the library can skip a fresh refresh", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const { Spy, state } = spyRemote();
  await RemoteLibAdapter.connect(
    config,
    storeFor({ cookie: "c", macDms: macDmsArg }),
    createLogger({ level: "silent" }),
    Spy as never,
  );
  expect(state.initConfig?.["macDms"]).toEqual(macDmsArg);
});

test("a refresh the library skipped (cookieData unchanged) is not written back", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const saved: string[] = [];
  const stored = { ...fresh, region: "amazon.co.uk" };
  const { Spy, state } = spyRemote();
  state.cookieData = { ...stored };
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor(stored, async (_e, c) => void saved.push(c)),
    createLogger({ level: "silent" }),
    Spy as never,
  );
  state.listener!("c", "s", macDmsArg);
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(saved).toEqual([]);
});

test("a dry run (persistSession false) never rewrites the session entry", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const saved: string[] = [];
  const { Spy, state } = spyRemote();
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor({ cookie: "c", region: "amazon.co.uk" }, async (_e, c) => void saved.push(c)),
    createLogger({ level: "silent" }),
    Spy as never,
    { persistSession: false },
  );
  state.listener!("c", "s", macDmsArg);
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(saved).toEqual([]);
});

test("a failed session save is reported by flushSessionSaves", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const { Spy, state } = spyRemote();
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor({ cookie: "c" }, async () => {
      throw new Error("pass exited 1");
    }),
    createLogger({ level: "silent" }),
    Spy as never,
  );
  state.listener!("c", "s", macDmsArg);
  expect(await adapter.flushSessionSaves()).toEqual(["pass exited 1"]);
});

// Key names and value kinds of a session captured by a real login on amazon.co.uk (recorded
// 2026-11-30, values replaced). Every field alexa-remote2 and alexa-cookie2 need to renew the
// session is present under exactly the names isCompleteSession checks, so a login capture gap
// or a renamed field is not the cause of the "incomplete" warning.
const realShapeSession = () => ({
  loginCookie: "login-cookie-1",
  frc: "frc-1",
  "map-md": "map-md-1",
  deviceId: "device-id-1",
  deviceAppName: "app-name-1",
  deviceSerial: "device-serial-1",
  refreshToken: "refresh-token-1",
  accessToken: "access-token-1",
  tokenDate: 1700000000000,
  macDms: { device_private_key: "private-key-1", adp_token: "adp-token-1" },
  amazonPage: "amazon.co.uk",
  localCookie: "local-cookie-1",
  csrf: "csrf-1",
  dataVersion: 2,
  region: "amazon.co.uk",
  capturedAt: "2026-11-30T00:00:23.792Z",
});

const spyLogger = () => {
  const warn = jest.fn();
  const logger = { warn, info: jest.fn(), error: jest.fn(), debug: jest.fn() };
  return { logger: logger as never, warn };
};

test("no renewal (cookieData still null, as when the library skips a young session) is silent", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const saved: string[] = [];
  const { Spy, state } = spyRemote();
  // Real library behaviour: the initial cookie is a string, so cookieData stays null and the
  // library still emits "cookie" for it (and tokens under 24h old skip the refresh).
  (state as { cookieData?: object | null }).cookieData = null;
  const { logger, warn } = spyLogger();
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor(realShapeSession(), async (_e, c) => void saved.push(c)),
    logger,
    Spy as never,
  );
  state.listener!("c", "s", macDmsArg);
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(warn).not.toHaveBeenCalled();
  expect(saved).toEqual([]);
});

test("a real-shape session renewed by the library is persisted whole, with every field kept", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const saved: string[] = [];
  const { Spy, state } = spyRemote();
  state.cookieData = {
    ...realShapeSession(),
    localCookie: "local-cookie-2",
    csrf: "csrf-2",
    tokenDate: 1700000100000,
  };
  const { logger, warn } = spyLogger();
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor(realShapeSession(), async (_e, c) => void saved.push(c)),
    logger,
    Spy as never,
  );
  state.listener!("c", "s", macDmsArg);
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(warn).not.toHaveBeenCalled();
  expect(saved).toHaveLength(1);
  const persisted = JSON.parse(saved[0]!) as Record<string, unknown>;
  expect(Object.keys(persisted).sort()).toEqual(Object.keys(realShapeSession()).sort());
  expect(persisted["localCookie"]).toBe("local-cookie-2");
  expect(persisted["refreshToken"]).toBe("refresh-token-1");
  expect(persisted["loginCookie"]).toBe("login-cookie-1");
});

test("a renewed but partial cookieData warns once per attempt and never overwrites the stored session", async () => {
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const saved: string[] = [];
  const { Spy, state } = spyRemote();
  state.cookieData = { localCookie: "local-cookie-2", tokenDate: 1700000100000 };
  const { logger, warn } = spyLogger();
  const adapter = await RemoteLibAdapter.connect(
    config,
    storeFor(realShapeSession(), async (_e, c) => void saved.push(c)),
    logger,
    Spy as never,
  );
  expect(await adapter.flushSessionSaves()).toEqual([]);
  expect(warn).toHaveBeenCalledTimes(1);
  expect(warn).toHaveBeenCalledWith("refreshed session is incomplete; not persisted");
  expect(saved).toEqual([]);
});
