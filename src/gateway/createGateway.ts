import type { Config } from "../utils/config.js";
import type { Logger } from "../utils/logging.js";
import type { AlexaGateway, Planner, WriteFlags } from "../utils/types.js";
import { withLogging } from "./decorators/logging.js";
import { withAuditLog } from "./decorators/audit.js";
import { withDryRunGuard } from "./decorators/dryRunGuard.js";
import { withSnapshot } from "./decorators/snapshot.js";
import { withVerifyAfterDelete } from "./decorators/verifyAfterWrite.js";
import { withRetry } from "./decorators/retry.js";
import { createRateLimiter, withRateLimit, type RateLimiter } from "./decorators/rateLimit.js";

export interface GatewayDeps {
  adapter: AlexaGateway;
  plan?: Planner;
  logger: Logger;
  flags: WriteFlags;
  // Required on purpose: there is no way to build a gateway whose deletes skip the snapshot.
  snapshotDir: string;
  onSnapshot?: (file: string) => void;
  // Required on purpose, like snapshotDir: every applied write is appended here.
  auditFile: string;
  onAuditError?: (message: string) => void;
  sleep?: (ms: number) => Promise<void>;
  limiter?: RateLimiter;
}

export type GatewayConfig = Pick<
  Config,
  "minRequestIntervalMs" | "retryAttempts" | "retryBaseMs" | "verifyDelayMs"
>;

// Composition root. Order, outside in:
//   Logging -> Audit -> DryRunGuard -> Snapshot -> VerifyAfterDelete -> Retry (reads) -> RateLimit -> adapter
// A skipped write never reaches the snapshot, limiter, verify or retry; verify reads are retried and
// rate limited because they go through the layers below it.
export function createGateway(config: GatewayConfig, deps: GatewayDeps): AlexaGateway {
  const limiter = deps.limiter ?? createRateLimiter(config.minRequestIntervalMs);
  let gateway = withRateLimit(deps.adapter, limiter);
  gateway = withRetry(gateway, {
    attempts: config.retryAttempts,
    baseMs: config.retryBaseMs,
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  });
  gateway = withVerifyAfterDelete(gateway, {
    delayMs: config.verifyDelayMs,
    ...(deps.sleep ? { sleep: deps.sleep } : {}),
  });
  gateway = withSnapshot(gateway, {
    dir: deps.snapshotDir,
    ...(deps.onSnapshot ? { onSnapshot: deps.onSnapshot } : {}),
  });
  gateway = withDryRunGuard(gateway, deps.flags, deps.plan);
  gateway = withAuditLog(gateway, {
    file: deps.auditFile,
    ...(deps.onAuditError ? { onError: deps.onAuditError } : {}),
  });
  return withLogging(gateway, deps.logger);
}
