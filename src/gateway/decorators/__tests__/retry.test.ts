import { expect, jest, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import {
  AlexaError,
  AmbiguousForbiddenError,
  AuthExpiredError,
  RateLimitedError,
} from "../../../utils/errors.js";
import { withRetry } from "../retry.js";

const opts = (sleep = jest.fn<(ms: number) => Promise<void>>(async () => undefined)) => ({
  attempts: 3,
  baseMs: 100,
  sleep,
  random: () => 1,
});

test("retries a failing read and returns the eventual result", async () => {
  let n = 0;
  const fake = createFakeGateway({
    listDevices: () => {
      if (++n < 3) throw new AlexaError("boom");
      return [];
    },
  });
  const sleep = jest.fn<(ms: number) => Promise<void>>(async () => undefined);
  await expect(withRetry(fake, opts(sleep)).listDevices()).resolves.toEqual([]);
  expect(fake.calls).toHaveLength(3);
  expect(sleep).toHaveBeenNthCalledWith(1, 100);
  expect(sleep).toHaveBeenNthCalledWith(2, 200);
});

test("gives up after the configured attempts and rethrows", async () => {
  const fake = createFakeGateway({
    listGroups: () => {
      throw new AlexaError("down");
    },
  });
  await expect(withRetry(fake, opts()).listGroups()).rejects.toThrow("down");
  expect(fake.calls).toHaveLength(3);
});

test("never retries a write", async () => {
  const fake = createFakeGateway({
    renameDevice: () => {
      throw new AlexaError("boom");
    },
  });
  await expect(withRetry(fake, opts()).renameDevice("d", "n")).rejects.toThrow("boom");
  expect(fake.calls).toHaveLength(1);
});

test("never retries a destructive operation", async () => {
  const fake = createFakeGateway({
    deleteGroup: () => {
      throw new AlexaError("boom");
    },
  });
  await expect(withRetry(fake, opts()).deleteGroup("g")).rejects.toThrow();
  expect(fake.calls).toHaveLength(1);
});

test("does not retry auth failures", async () => {
  const fake = createFakeGateway({
    listDevices: () => {
      throw new AuthExpiredError();
    },
  });
  await expect(withRetry(fake, opts()).listDevices()).rejects.toBeInstanceOf(AuthExpiredError);
  expect(fake.calls).toHaveLength(1);
});

test("does not retry an ambiguous 403 (no relogin or retry loops)", async () => {
  const fake = createFakeGateway({
    listDevices: () => {
      throw new AmbiguousForbiddenError("/api/x", "HTTP 403");
    },
  });
  await expect(withRetry(fake, opts()).listDevices()).rejects.toBeInstanceOf(
    AmbiguousForbiddenError,
  );
  expect(fake.calls).toHaveLength(1);
});

test("honours retry-after on rate limiting", async () => {
  let n = 0;
  const fake = createFakeGateway({
    listDevices: () => {
      if (++n === 1) throw new RateLimitedError(5000);
      return [];
    },
  });
  const sleep = jest.fn<(ms: number) => Promise<void>>(async () => undefined);
  await withRetry(fake, opts(sleep)).listDevices();
  expect(sleep).toHaveBeenCalledWith(5000);
});
