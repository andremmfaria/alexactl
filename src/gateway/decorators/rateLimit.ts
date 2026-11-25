import { intercept } from "../intercept.js";
import type { AlexaGateway } from "../../utils/types.js";
import { defaultSleep } from "./retry.js";

export interface RateLimiter {
  schedule<T>(fn: () => Promise<T>): Promise<T>;
}

export interface RateLimiterDeps {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

// Serial minimum-interval limiter. Amazon's private API documents no limit, so we space calls
// out for politeness (default 600 ms).
export function createRateLimiter(minIntervalMs: number, deps: RateLimiterDeps = {}): RateLimiter {
  const now = deps.now ?? Date.now;
  const sleep = deps.sleep ?? defaultSleep;
  let lastCallAt = Number.NEGATIVE_INFINITY;
  let chain: Promise<unknown> = Promise.resolve();

  return {
    schedule<T>(fn: () => Promise<T>): Promise<T> {
      const run = chain.then(async () => {
        const wait = Math.max(0, minIntervalMs - (now() - lastCallAt));
        if (wait > 0) await sleep(wait);
        lastCallAt = now();
        return fn();
      });
      // Keep the chain alive after a failure so one error does not block later calls.
      chain = run.catch(() => undefined);
      return run;
    },
  };
}

export function withRateLimit(gateway: AlexaGateway, limiter: RateLimiter): AlexaGateway {
  return intercept(gateway, (_op, _args, next) => limiter.schedule(next));
}
