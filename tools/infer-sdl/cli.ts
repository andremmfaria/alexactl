import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { inferSdl, type SourceDoc } from "./infer.ts";

const USAGE =
  "usage: node tools/infer-sdl/cli.js [--graphql-dir <dir>] [--check]\n" +
  "  default dir: lib/alexa-client/spec/graphql (reads operations/*.graphql)\n" +
  "  --check: regenerate in memory, compare with the committed files, exit 1 on a difference";

const SDL_FILE = "schema.reconstructed.graphql";
const JSON_FILE = "inferred-types.json";

function option(args: string[], name: string, fallback: string): string {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}

function readDocs(opsDir: string): SourceDoc[] {
  return readdirSync(opsDir)
    .filter((f) => f.endsWith(".graphql"))
    .sort()
    .map((file) => ({ file, source: readFileSync(join(opsDir, file), "utf8") }));
}

function firstDifference(want: string, have: string): string {
  const a = want.split("\n");
  const b = have.split("\n");
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (a[i] !== b[i])
      return `line ${i + 1}: generated ${JSON.stringify(a[i] ?? "<end>")}, committed ${JSON.stringify(b[i] ?? "<end>")}`;
  }
  return "no difference";
}

function main(args: string[]): number {
  if (args.includes("--help")) {
    console.log(USAGE);
    return 0;
  }
  const dir = resolve(option(args, "--graphql-dir", "lib/alexa-client/spec/graphql"));
  const docs = readDocs(join(dir, "operations"));
  if (docs.length === 0) throw new Error(`no .graphql documents in ${join(dir, "operations")}`);
  const result = inferSdl(docs);
  const outputs: [string, string][] = [
    [join(dir, SDL_FILE), result.sdl],
    [join(dir, JSON_FILE), result.json],
  ];
  const summary =
    `${result.operations} operations validated, ${result.inferred.length} types, ` +
    `${result.fieldCount} fields inferred`;
  if (args.includes("--check")) {
    const bad: string[] = [];
    for (const [path, want] of outputs) {
      const have = existsSync(path) ? readFileSync(path, "utf8") : "";
      if (have !== want) bad.push(`${path}: ${firstDifference(want, have)}`);
    }
    if (bad.length > 0) {
      console.error(`infer-sdl: out of date, run npm run spec:infer-sdl\n${bad.join("\n")}`);
      return 1;
    }
    console.log(`infer-sdl: up to date (${summary})`);
    return 0;
  }
  for (const [path, text] of outputs) {
    writeFileSync(path, text);
    console.log(`wrote ${path}`);
  }
  console.log(`infer-sdl: ${summary}`);
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (err) {
  console.error(`infer-sdl: ${err instanceof Error ? err.message : "failed"}`);
  process.exitCode = 1;
}
