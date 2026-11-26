import { expect, test } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { createFakeGateway } from "../../testing/fakeGateway.js";
import { createLogger } from "../../utils/logging.js";
import { SkipReason } from "../../utils/types.js";
import { createGateway } from "../createGateway.js";
import type { RateLimiter } from "../decorators/rateLimit.js";

const snapshotDir = fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-snap-"));
const auditFile = path.join(
  fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-audit-")),
  "audit.jsonl",
);
const config = { minRequestIntervalMs: 100, retryAttempts: 2, retryBaseMs: 0, verifyDelayMs: 0 };
const quiet = () =>
  createLogger({ level: "silent", stream: new Writable({ write: (_c, _e, cb) => cb() }) });
function countingLimiter() {
  const limiter: RateLimiter & { count: number } = {
    count: 0,
    schedule(fn) {
      limiter.count++;
      return fn();
    },
  };
  return limiter;
}

test("a skipped write never reaches the limiter or the adapter", async () => {
  const adapter = createFakeGateway();
  const limiter = countingLimiter();
  const gateway = createGateway(config, {
    adapter,
    logger: quiet(),
    flags: {},
    limiter,
    snapshotDir,
    auditFile,
  });
  const outcome = await gateway.renameDevice("d", "n");
  expect(outcome).toMatchObject({ applied: false, reason: SkipReason.DryRun });
  expect(limiter.count).toBe(0);
  expect(adapter.calls).toEqual([]);
});

test("an applied destructive call is snapshotted then verified by limited reads", async () => {
  let reads = 0;
  const adapter = createFakeGateway({
    listGroups: () =>
      ++reads === 1 ? [{ id: "g1", name: "n", memberIds: [], source: "graphql" }] : [],
  });
  const limiter = countingLimiter();
  const gateway = createGateway(config, {
    adapter,
    logger: quiet(),
    flags: { yes: true, confirm: "g1" },
    snapshotDir,
    auditFile,
    limiter,
    sleep: async () => undefined,
  });
  await gateway.deleteGroup("g1");
  expect(adapter.calls.map(([op]) => op)).toEqual([
    "listGroups",
    "deleteGroup",
    "listGroups",
    "listGroups",
  ]);
  expect(limiter.count).toBe(4);
});

test("reads are retried through the full stack, writes are not", async () => {
  let reads = 0;
  const adapter = createFakeGateway({
    listDevices: () => {
      if (++reads === 1) throw new Error("flaky");
      return [];
    },
    renameDevice: () => {
      throw new Error("write failed");
    },
  });
  const gateway = createGateway(config, {
    adapter,
    logger: quiet(),
    flags: { yes: true },
    snapshotDir,
    auditFile,
    limiter: countingLimiter(),
    sleep: async () => undefined,
  });
  await expect(gateway.listDevices()).resolves.toEqual([]);
  await expect(gateway.renameDevice("d", "n")).rejects.toThrow("write failed");
  expect(adapter.calls.filter(([op]) => op === "renameDevice")).toHaveLength(1);
});
