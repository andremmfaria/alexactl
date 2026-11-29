import { expect } from "@jest/globals";
import { liveTest, runLive } from "../../../support/live.js";

liveTest("live: routines list --json returns a list", async () => {
  const run = await runLive(["routines", "list", "--json"]);
  expect(run.code).toBe(0);
  expect(Array.isArray(JSON.parse(run.stdout))).toBe(true);
});
