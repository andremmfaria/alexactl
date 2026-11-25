import { intercept } from "../intercept.js";
import { OPERATIONS, OpKind, type AlexaGateway } from "../../utils/types.js";
import {
  AmbiguousForbiddenError,
  AuthExpiredError,
  ConfigError,
  EndpointRetiredError,
  RateLimitedError,
  ResponseShapeError,
  UsageError,
} from "../../utils/errors.js";

export interface RetryOptions {
  attempts: number;
  baseMs: number;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
}

export const defaultSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

function isRetryable(err: unknown): boolean {
  return !(
    err instanceof AuthExpiredError ||
    err instanceof EndpointRetiredError ||
    err instanceof AmbiguousForbiddenError ||
    err instanceof ResponseShapeError ||
    err instanceof ConfigError ||
    err instanceof UsageError
  );
}

// Reads only. A duplicated write on a real account is worse than a failed one, so writes and
// destructive operations are never retried.
export function withRetry(gateway: AlexaGateway, options: RetryOptions): AlexaGateway {
  const sleep = options.sleep ?? defaultSleep;
  const random = options.random ?? Math.random;
  return intercept(gateway, async (op, _args, next) => {
    if (OPERATIONS[op].kind !== OpKind.Read) return next();
    for (let attempt = 1; ; attempt++) {
      try {
        return await next();
      } catch (err) {
        if (attempt >= options.attempts || !isRetryable(err)) throw err;
        const backoff = options.baseMs * 2 ** (attempt - 1) * (0.5 + random() / 2);
        const wait =
          err instanceof RateLimitedError && err.retryAfterMs !== undefined
            ? Math.max(err.retryAfterMs, backoff)
            : backoff;
        await sleep(wait);
      }
    }
  });
}
