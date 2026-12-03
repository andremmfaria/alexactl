import { run } from "./generate.ts";

// usage: npm run spec:coverage [-- --check] [--root <repo>]
// Writes lib/alexa-client/COVERAGE.md. With --check it regenerates in memory and exits 1 when the
// committed file differs.

const args = process.argv.slice(2);
const i = args.indexOf("--root");
const root = i >= 0 && args[i + 1] ? args[i + 1] : process.cwd();
try {
  const res = run(root, args.includes("--check"));
  (res.ok ? console.log : console.error)(res.message);
  process.exitCode = res.ok ? 0 : 1;
} catch (e) {
  console.error(e instanceof Error ? e.message : "coverage-report failed");
  process.exitCode = 1;
}
