import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { scanTree, shorten, validateAllowlist } from "./scan.ts";

const USAGE = "usage: node tools/redact/cli.ts check [--root <dir>] [--allowlist <file>]";

function option(args: string[], name: string, fallback: string): string {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? (args[i + 1] as string) : fallback;
}

function main(args: string[]): number {
  if (args[0] !== "check") {
    console.error(USAGE);
    return 2;
  }
  const root = resolve(option(args, "--root", process.cwd()));
  const allowFile = resolve(root, option(args, "--allowlist", "tools/redact/allowlist.json"));
  const allow = existsSync(allowFile)
    ? validateAllowlist(JSON.parse(readFileSync(allowFile, "utf8")))
    : [];
  const result = scanTree(root, allow);
  for (const f of result.hits) console.log(`${f.path}:${f.line} ${f.kind} ${shorten(f.match)}`);
  for (const a of result.unusedAllow) {
    console.log(`${a.path} unused allowlist entry (${a.kind}), remove it`);
  }
  console.log(
    `redact check: ${result.filesScanned} files, ${result.hits.length} hits, ` +
      `${result.suppressed} allowlisted, ${result.unusedAllow.length} unused allowlist entries`,
  );
  return result.hits.length > 0 || result.unusedAllow.length > 0 ? 1 : 0;
}

process.exitCode = main(process.argv.slice(2));
