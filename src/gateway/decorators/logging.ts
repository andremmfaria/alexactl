import type { Logger } from "../../utils/logging.js";
import { intercept } from "../intercept.js";
import type { AlexaGateway } from "../../utils/types.js";

// Logs operation name and outcome only. Arguments are never logged: they can carry spoken text
// or identifiers, and secrets must not reach the log by construction.
export function withLogging(gateway: AlexaGateway, logger: Logger): AlexaGateway {
  return intercept(gateway, async (op, _args, next) => {
    logger.debug({ op }, "gateway call");
    const started = Date.now();
    try {
      const result = await next();
      const applied =
        result !== null && typeof result === "object" && "applied" in result
          ? (result as { applied: boolean }).applied
          : undefined;
      logger.info({ op, applied, ms: Date.now() - started }, "gateway call done");
      return result;
    } catch (err) {
      logger.warn(
        { op, ms: Date.now() - started, err: (err as Error).message },
        "gateway call failed",
      );
      throw err;
    }
  });
}
