import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { extractAppendixB, renderAppendixB } from "./appendixB.ts";
import { extractCallsites, renderCallsites } from "./callsites.ts";

// usage: npm run spec:extract (node build/tools/extract/cli.js) [--root <repo>]
// Reads the committed research markdown only. No network, no evaluation of the input.

function main(args: string[]): void {
  const i = args.indexOf("--root");
  const root = resolve(i >= 0 && args[i + 1] ? args[i + 1] : process.cwd());
  const research = join(root, "docs/project/research");
  const outDir = join(root, "lib/alexa-client/spec/extracted");
  const write = (rel: string, text: string): void => {
    const file = join(outDir, rel);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };

  const calls = renderCallsites(
    extractCallsites(readFileSync(join(research, "R-011-alexa-app-rest-callsites.md"), "utf8")),
  );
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
  console.log("spec:extract ok");
}

try {
  main(process.argv.slice(2));
} catch (e) {
  console.error(e instanceof Error ? e.message : "extract failed");
  process.exitCode = 1;
}
