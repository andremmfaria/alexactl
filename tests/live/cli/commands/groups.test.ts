import { expect } from "@jest/globals";
import { liveTest, runLive } from "../../../support/live.js";

liveTest("live: groups list --json returns a list", async () => {
  const run = await runLive(["groups", "list", "--json"]);
  expect(run.code).toBe(0);
  expect(Array.isArray(JSON.parse(run.stdout))).toBe(true);
});
