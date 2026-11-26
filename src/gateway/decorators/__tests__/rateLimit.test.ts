import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { createRateLimiter, withRateLimit, type RateLimiter } from "../rateLimit.js";

test("spaces calls by the minimum interval", async () => {
  let clock = 1000;
  const sleeps: number[] = [];
  const limiter = createRateLimiter(600, {
    now: () => clock,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock += ms;
    },
  });
  await limiter.schedule(async () => 1);
  await limiter.schedule(async () => 2);
  clock += 100;
  await limiter.schedule(async () => 3);
  expect(sleeps).toEqual([600, 500]);
});

test("runs calls serially in order", async () => {
  const limiter = createRateLimiter(0, { sleep: async () => undefined });
  const order: number[] = [];
  await Promise.all([
    limiter.schedule(async () => order.push(1)),
    limiter.schedule(async () => order.push(2)),
    limiter.schedule(async () => order.push(3)),
  ]);
  expect(order).toEqual([1, 2, 3]);
});

test("a failed call does not block later calls", async () => {
  const limiter = createRateLimiter(0, { sleep: async () => undefined });
  await expect(limiter.schedule(async () => Promise.reject(new Error("x")))).rejects.toThrow("x");
  await expect(limiter.schedule(async () => "ok")).resolves.toBe("ok");
});

test("withRateLimit routes every gateway call through the limiter", async () => {
  let scheduled = 0;
  const limiter: RateLimiter = {
    schedule: (fn) => {
      scheduled++;
      return fn();
    },
  };
  const fake = createFakeGateway();
  const gateway = withRateLimit(fake, limiter);
  await gateway.listDevices();
  await gateway.renameDevice("d", "n");
  expect(scheduled).toBe(2);
});
