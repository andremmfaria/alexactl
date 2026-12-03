import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { loadScope } from "./scope.ts";
import { extractAppendixB, renderAppendixB } from "./appendixB.ts";
import { extractCallsites, renderCallsites } from "./callsites.ts";

// usage: npm run spec:extract (node build/tools/extract/cli.js) [--check] [--root <repo>]
// With --check nothing is written: the committed outputs are compared with a fresh run and the
// command exits 1 naming each file that differs. The gitignored .local files are never compared.
// Reads the committed research markdown only. No network, no evaluation of the input.

function main(args: string[]): void {
  const i = args.indexOf("--root");
  const root = resolve(i >= 0 && args[i + 1] ? args[i + 1] : process.cwd());
  const research = join(root, "docs/project/research");
  const outDir = join(root, "lib/alexa-client/spec/extracted");
  const check = args.includes("--check");
  const stale: string[] = [];
  const write = (rel: string, text: string): void => {
    const file = join(outDir, rel);
    if (check) {
      if (
        !rel.startsWith(".local/") &&
        (!existsSync(file) || readFileSync(file, "utf8") !== text)
      ) {
        stale.push(file);
      }
      return;
    }
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };

  const scope = loadScope(readFileSync(join(root, "lib/alexa-client/spec/scope.yaml"), "utf8"));
  const calls = renderCallsites(
    extractCallsites(readFileSync(join(research, "R-011-alexa-app-rest-callsites.md"), "utf8")),
    scope.restFamilies,
  );
  const counts = (JSON.parse(calls.committed) as { counts: { scoped: number; outOfScope: number } })
    .counts;
  if (counts.scoped !== scope.restCatalogCount || counts.outOfScope !== scope.excludedRest) {
    throw new Error(
      `scope: catalog has ${counts.scoped} scoped and ${counts.outOfScope} excluded rows, ` +
        `scope.yaml asserts ${scope.restCatalogCount} and ${scope.excludedRest}`,
    );
  }
  write("callsites.json", calls.committed);
  write("rejected.json", calls.rejected);
  write(".local/callsites.full.json", calls.local);

  // scope.yaml graphqlOperations is empty today, so no names are committed (D-003).
  const names = renderAppendixB(
    extractAppendixB(readFileSync(join(research, "R-010-alexa-app-api-spec.md"), "utf8")),
    [],
  );
  write("appendix-b-index.json", names.committed);
  write(".local/appendix-b-names.json", names.local);
  if (stale.length > 0) {
    console.error(`spec:extract: out of date, run npm run spec:extract\n${stale.join("\n")}`);
    process.exitCode = 1;
    return;
  }
  console.log(check ? "spec:extract: up to date" : "spec:extract ok");
}

try {
  main(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof Error ? e.message : "extract failed");
  process.exitCode = 1;
}
