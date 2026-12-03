import { run } from "./generate.ts";

// usage: npm run spec:gen-rest [-- --check] [--root <repo>]
// Writes spec/rest/catalog.generated.tsp and spec/openapi/openapi.yaml. With --check it builds in a
// temp directory instead and exits 1 when a committed file differs.

function main(args: string[]): number {
  const i = args.indexOf("--root");
  const root = i >= 0 && args[i + 1] ? args[i + 1] : process.cwd();
  const res = run(root, args.includes("--check"));
  (res.ok ? console.log : console.error)(res.message);
  return res.ok ? 0 : 1;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof Error ? e.message : "gen-rest failed");
  process.exitCode = 1;
}
