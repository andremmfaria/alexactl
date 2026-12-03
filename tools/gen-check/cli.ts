import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

// usage: npm run gen:check (builds tools, then node build/tools/gen-check/cli.js)
// Runs every generator in its --check mode and exits 1 when any reports drift. To add a generator,
// append one line to CHECKS: its cli path under build/tools and any extra arguments. All checks
// run even after a failure so one run lists every stale file.

const CHECKS: readonly (readonly string[])[] = [
  ["extract/cli.js", "--check"],
  ["extract/identityCli.js", "--check"],
  ["gen-rest/cli.js", "--check"],
  ["infer-sdl/cli.js", "--check"],
  ["codegen-rest/cli.js", "--check"],
  ["codegen-graphql/cli.js", "--check"],
  ["emit-zod/cli.js", "--check"],
  ["coverage-report/cli.js", "--check"],
];

function main(): number {
  const buildTools = fileURLToPath(new URL("..", import.meta.url));
  const failed: string[] = [];
  for (const [cli, ...args] of CHECKS) {
    const res = spawnSync(process.execPath, [buildTools + cli, ...args], { stdio: "inherit" });
    if (res.status !== 0) failed.push(cli);
  }
  if (failed.length > 0) {
    console.error(`gen:check: drift or failure in ${failed.join(", ")}`);
    return 1;
  }
  console.log(`gen:check: ${CHECKS.length} checks clean`);
  return 0;
}

process.exitCode = main();
