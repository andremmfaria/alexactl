import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { SkipReason } from "../../../utils/types.js";
import { createRenderer } from "../../render.js";
import * as settings from "../settings.js";

function ctx(overrides = {}) {
  const gateway = createFakeGateway(overrides);
  return {
    gateway,
    ctx: { gateway, render: createRenderer({ json: true, write: () => undefined }) },
  };
}

test("setVolume reports a skipped write as not applied", async () => {
  const { ctx: c } = ctx({
    setVolume: () => ({ applied: false, reason: SkipReason.DryRun, preview: [] }),
  });
  expect((await settings.setVolume(c, "S1", 50)).applied).toBe(false);
});

test("setVolume sends the level to the gateway when applied", async () => {
  const { ctx: c, gateway } = ctx();
  expect((await settings.setVolume(c, "S1", 50)).applied).toBe(true);
  expect(gateway.calls[0]).toEqual(["setVolume", ["S1", 50]]);
});

test("speak and announce use the matching gateway mode", async () => {
  const { ctx: c, gateway } = ctx();
  await settings.speak(c, "S1", "hello");
  await settings.announce(c, "S1", "dinner");
  expect(gateway.calls).toEqual([
    ["speak", ["S1", "hello", "speak"]],
    ["speak", ["S1", "dinner", "announce"]],
  ]);
});

test("setDoNotDisturb passes the boolean", async () => {
  const { ctx: c, gateway } = ctx();
  await settings.setDoNotDisturb(c, "S1", true);
  expect(gateway.calls[0]).toEqual(["setDoNotDisturb", ["S1", true]]);
});

test("createAlarmOrTimer builds a draft for the gateway", async () => {
  const { ctx: c, gateway } = ctx();
  const result = await settings.createAlarmOrTimer(c, "S1", "Alarm", "Wake up", 123);
  expect(result.applied).toBe(true);
  expect(gateway.calls[0]).toEqual([
    "createNotification",
    [{ deviceSerialOrName: "S1", type: "Alarm", label: "Wake up", value: 123 }],
  ]);
});

test("createAlarmOrTimer rejects an unknown type before calling the gateway", async () => {
  const { ctx: c, gateway } = ctx();
  await expect(settings.createAlarmOrTimer(c, "S1", "Nap", "x", 1)).rejects.toThrow(/Unknown type/);
  expect(gateway.calls).toEqual([]);
});

test("deleteAlarmOrTimer refuses without --yes and applies with it", async () => {
  const refused = ctx({
    deleteNotification: () => ({
      applied: false,
      reason: SkipReason.DestructiveNeedsYes,
      preview: [],
    }),
  });
  expect((await settings.deleteAlarmOrTimer(refused.ctx, "n1")).applied).toBe(false);
  const ok = ctx();
  expect((await settings.deleteAlarmOrTimer(ok.ctx, "n1")).applied).toBe(true);
});

test("listAlarmsAndTimers prints raw notifications in JSON mode", async () => {
  const out: string[] = [];
  const gateway = createFakeGateway({
    listAlarmsAndTimers: () => [
      {
        id: "n1",
        type: "Alarm",
        deviceSerialNumber: "S1",
        status: "ON",
        label: null,
        raw: { id: "n1", type: "Alarm" },
      },
    ],
  });
  await settings.listAlarmsAndTimers({
    gateway,
    render: createRenderer({ json: true, write: (t) => void out.push(t) }),
  });
  expect(JSON.parse(out.join(""))).toEqual([{ id: "n1", type: "Alarm" }]);
});
