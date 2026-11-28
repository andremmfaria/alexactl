import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { createSessionStore } from "../../../session/sessionStore.js";
import { loadConfig } from "../../../utils/config.js";
import {
  AuthExpiredError,
  AmbiguousForbiddenError,
  ResponseShapeError,
} from "../../../utils/errors.js";
import { createRenderer } from "../../render.js";
import { nodeVersionOk, runDoctor, type DoctorContext } from "../doctor.js";

const render = createRenderer({ json: true, write: () => undefined });
const config = () => loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
const store = (value: string | null | Error) =>
  createSessionStore("alexactl/session", {
    passShow: async () => {
      if (value instanceof Error) throw value;
      return value;
    },
    passInsertMultiline: async () => undefined,
  });
const status = (r: Awaited<ReturnType<typeof runDoctor>>, name: string) =>
  r.checks.find((c) => c.name.startsWith(name))?.status;

async function ctx(over: Partial<DoctorContext> = {}): Promise<DoctorContext> {
  return {
    config: await config(),
    store: store(
      JSON.stringify({
        cookie: "SECRET",
        capturedAt: "2026-11-01T00:00:00.000Z",
        region: "amazon.co.uk",
      }),
    ),
    render,
    online: false,
    nodeVersion: "24.1.0",
    now: () => new Date("2026-11-29T00:00:00.000Z"),
    ...over,
  };
}

test("nodeVersionOk compares against the engines minimum", () => {
  expect(nodeVersionOk("22.18.0")).toBe(true);
  expect(nodeVersionOk("v24.22.0")).toBe(true);
  expect(nodeVersionOk("22.17.9")).toBe(false);
  expect(nodeVersionOk("20.0.0")).toBe(false);
});

test("a healthy offline run passes, reports age and skips the online probes", async () => {
  const report = await runDoctor(await ctx());
  expect(report.ok).toBe(true);
  expect(report.online).toBe(false);
  expect(status(report, "config")).toBe("ok");
  expect(status(report, "pass available")).toBe("ok");
  expect(report.checks.find((c) => c.name === "session age")!.detail).toMatch(/28 day/);
  expect(status(report, "session region")).toBe("ok");
  expect(report.checks.filter((c) => c.name.startsWith("online")).map((c) => c.status)).toEqual([
    "skipped",
    "skipped",
    "skipped",
  ]);
  expect(JSON.stringify(report)).not.toContain("SECRET");
});

test("doctor lists the experimental commands and operations as a warning, not a failure", async () => {
  const report = await runDoctor(await ctx());
  const check = report.checks.find((c) => c.name === "experimental commands")!;
  expect(check.status).toBe("warn");
  expect(check.detail).toContain("groups set-members");
  expect(check.detail).toContain("routines import");
  expect(check.detail).toContain("forgetEndpoint");
  expect(report.ok).toBe(true);
});

test("offline mode never touches the gateway even if one is supplied", async () => {
  const gateway = createFakeGateway();
  await runDoctor(await ctx({ gateway }));
  expect(gateway.calls).toEqual([]);
});

test("a missing session, a region mismatch and a bad node version fail", async () => {
  expect((await runDoctor(await ctx({ store: store(null) }))).ok).toBe(false);
  const mismatch = await runDoctor(
    await ctx({ store: store(JSON.stringify({ region: "amazon.com", capturedAt: "x" })) }),
  );
  expect(status(mismatch, "session region")).toBe("fail");
  expect(status(await runDoctor(await ctx({ nodeVersion: "20.1.0" })), "node version")).toBe(
    "fail",
  );
});

test("a session without a region only warns, and a broken pass fails", async () => {
  const noRegion = await runDoctor(
    await ctx({ store: store(JSON.stringify({ capturedAt: "x" })) }),
  );
  expect(status(noRegion, "session region")).toBe("warn");
  expect(noRegion.ok).toBe(true);
  const noPass = await runDoctor(
    await ctx({ store: store(new Error("Failed to run pass: ENOENT")) }),
  );
  expect(status(noPass, "pass / session")).toBe("fail");
});

test("an invalid config is reported without crashing", async () => {
  const report = await runDoctor(
    await ctx({ config: undefined, configError: "Invalid configuration: bogus", store: undefined }),
  );
  expect(report.checks[0]).toMatchObject({ name: "config", status: "fail" });
  expect(report.ok).toBe(false);
});

test("online probes read inventory, groups and routines only", async () => {
  const gateway = createFakeGateway({
    listDevices: () => [
      { kind: "echo", id: "S1", name: "E", type: "ECHO", reachability: "online", room: null },
      {
        kind: "smarthome",
        id: "e1",
        name: "L",
        type: "LIGHT",
        reachability: "unknown",
        room: null,
      },
    ],
    listGroups: () => [{ id: "g", name: "G", memberIds: [], source: "graphql" }],
    listRoutines: () => [],
  });
  const report = await runDoctor(await ctx({ online: true, gateway }));
  expect(gateway.calls.map(([op]) => op)).toEqual(["listDevices", "listGroups", "listRoutines"]);
  expect(report.checks.filter((c) => c.name.startsWith("online")).map((c) => c.status)).toEqual([
    "ok",
    "ok",
    "ok",
  ]);
  expect(report.ok).toBe(true);
});

test("schema drift, auth and ambiguous 403 are reported distinctly and fail the run", async () => {
  const gateway = createFakeGateway({
    listDevices: () => {
      throw new ResponseShapeError("getSmarthomeDevicesV2", "expected a flat list");
    },
    listGroups: () => {
      throw new AmbiguousForbiddenError("/nexus/v1/graphql", "HTTP 403");
    },
    listRoutines: () => {
      throw new AuthExpiredError();
    },
  });
  const report = await runDoctor(await ctx({ online: true, gateway }));
  expect(report.checks.filter((c) => c.name.startsWith("online")).map((c) => c.status)).toEqual([
    "drift",
    "rejected",
    "auth",
  ]);
  expect(report.ok).toBe(false);
});

test("a group read that fell back to the legacy phoenix route is a warning", async () => {
  const gateway = createFakeGateway({
    listGroups: () => [{ id: "g", name: "G", memberIds: [], source: "phoenix-legacy" }],
  });
  const report = await runDoctor(await ctx({ online: true, gateway }));
  expect(status(report, "online: groups")).toBe("warn");
  expect(report.ok).toBe(true);
});

test("--online with a failed connection reports it instead of throwing", async () => {
  const report = await runDoctor(await ctx({ online: true, connectError: new AuthExpiredError() }));
  expect(status(report, "online: connect")).toBe("auth");
  expect(report.ok).toBe(false);
});
