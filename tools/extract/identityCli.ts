import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { extractIdentity, pretty, renderProfiles, renderSpecJson } from "./identity.ts";

// usage: npm run spec:extract-identity (node build/tools/extract/identityCli.js) [--check] [--root <repo>]
// With --check nothing is written: profiles.yaml and spec.json are compared with a fresh run and the
// command exits 1 naming each file that differs.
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
  const specPath = join(specDir, "spec.json");
  const json = renderSpecJson(readFileSync(specPath, "utf8"), hosts, ids);
  const outputs: [string, string][] = [
    [yamlPath, await pretty(renderProfiles(profiles), yamlPath, "yaml")],
    [specPath, await pretty(json, specPath, "json")],
  ];
  if (args.includes("--check")) {
    const stale = outputs
      .filter(([path, want]) => !existsSync(path) || readFileSync(path, "utf8") !== want)
      .map(([path]) => path);
    if (stale.length > 0) {
      console.error(
        `spec:extract-identity: out of date, run npm run spec:extract-identity\n${stale.join("\n")}`,
      );
      process.exitCode = 1;
      return;
    }
    console.log("spec:extract-identity: up to date");
    return;
  }
  for (const [path, text] of outputs) writeFileSync(path, text);
  console.log(`spec:extract-identity ok (${hosts.length} hosts, ${ids.length} profiles)`);
}

main(process.argv.slice(2)).catch((e: unknown) => {
  console.error(e instanceof Error ? e.message : "extract-identity failed");
  process.exitCode = 1;
});
