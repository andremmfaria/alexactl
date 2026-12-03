// Entry point for `npm run test:live:client` (plan T5.0, D10). The live read harness is a plain
// script, not a Jest test, so it can never run from `npm test`, `npm run test:e2e` or
// `npm run test:live`. It does nothing unless ALEXACTL_LIVE_CLIENT=1 and --send are both given;
// `--dry` lists the request without a session. The TypeScript is compiled by tsc first, because
// Node 22 cannot run .ts files (npm script: tsc -p tests/live/alexa-client/tsconfig.build.json).
import { pathToFileURL } from "node:url";
import path from "node:path";

const entry = path.resolve("build/live-client/tests/live/alexa-client");
const { main } = await import(pathToFileURL(path.join(entry, "cli.js")).href);
const { realIo } = await import(pathToFileURL(path.join(entry, "real.js")).href);

const code = await main(
  process.argv.slice(2),
  realIo((line) => console.log(line)),
);
process.exit(code);
