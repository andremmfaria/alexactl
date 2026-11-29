import { expect } from "@jest/globals";
import { liveTest, runLive } from "../../../support/live.js";

liveTest("live: inventory --json returns the three lists", async () => {
  const run = await runLive(["inventory", "--json"]);
  expect(run.code).toBe(0);
  const inv = JSON.parse(run.stdout) as Record<string, unknown>;
  expect(Array.isArray(inv["echoDevices"])).toBe(true);
  expect(Array.isArray(inv["smarthomeDevices"])).toBe(true);
  expect(Array.isArray(inv["groups"])).toBe(true);
});
