import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { extractIdentity, pretty, renderProfiles, renderSpecJson } from "./identity.ts";

// usage: npm run spec:extract-identity (node build/tools/extract/identityCli.js) [--root <repo>]
// Reads the committed research markdown only. No network, no evaluation of the input.

async function main(args: string[]): Promise<void> {
  const i = args.indexOf("--root");
  const root = resolve(i >= 0 && args[i + 1] ? args[i + 1] : process.cwd());
  const research = join(root, "docs/project/research");
  const specDir = join(root, "lib/alexa-client/spec");
  const read = (f: string): string => readFileSync(join(research, f), "utf8");
  const { profiles, hosts } = extractIdentity({
    spec: read("R-010-alexa-app-api-spec.md"),
    sources: read("R-008-alexa-api-sources.md"),
    callsites: read("R-011-alexa-app-rest-callsites.md"),
  });
  const ids = (profiles as { profiles: { id: string }[] }).profiles.map((p) => p.id);
  const yamlPath = join(specDir, "profiles.yaml");
  writeFileSync(yamlPath, await pretty(renderProfiles(profiles), yamlPath, "yaml"));
  const specPath = join(specDir, "spec.json");
  const json = renderSpecJson(readFileSync(specPath, "utf8"), hosts, ids);
  writeFileSync(specPath, await pretty(json, specPath, "json"));
  console.log(`spec:extract-identity ok (${hosts.length} hosts, ${ids.length} profiles)`);
}

main(process.argv.slice(2)).catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "extract-identity failed");
  process.exitCode = 1;
});
