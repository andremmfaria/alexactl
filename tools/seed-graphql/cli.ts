import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { seedSpec } from "./seed.ts";

const USAGE = "usage: node tools/seed-graphql/cli.ts [--research <file>] [--spec-dir <dir>]";

function option(args: string[], name: string, fallback: string): string {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

function main(args: string[]): number {
  if (args.includes("--help")) {
    console.log(USAGE);
    return 0;
  }
  const research = resolve(
    option(args, "--research", "docs/project/research/R-010-alexa-app-api-spec.md"),
  );
  const specDir = resolve(option(args, "--spec-dir", "lib/alexa-client/spec"));
  const result = seedSpec(readFileSync(research, "utf8"), specDir);
  for (const f of result.written) console.log(`seeded  ${f}`);
  for (const f of result.skipped) console.log(`skipped ${f} (exists, not overwritten)`);
  console.log(
    `seed-graphql: ${result.written.length} written, ${result.skipped.length} skipped, ` +
      `${result.recordsAdded.length} records added, ${result.recordsSkipped.length} records kept`,
  );
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`seed-graphql: ${err instanceof Error ? err.message : "failed"}`);
  process.exitCode = 1;
}
