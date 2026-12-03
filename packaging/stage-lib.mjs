// Stages the lib/alexa-client workspace package inside a production staging tree (deb, rpm and
// desktop archives). The staging scripts copy package.json and package-lock.json into a clean
// directory and run `npm ci --omit=dev`, which links node_modules/@andremmfaria/alexa-client to
// lib/alexa-client; a link dangles once the tree is copied by nfpm, zipped or installed.
//   node packaging/stage-lib.mjs prepare  <stage>   before npm ci: stage lib/alexa-client/package.json
//   node packaging/stage-lib.mjs finalize <stage>   after npm ci: replace the link by a real copy
// Node's rmSync on a link removes the link only (also a Windows junction), never the target.
import { cpSync, existsSync, lstatSync, mkdirSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { excludeIdentity } from "./stage-filter.mjs";

const NAME = "@andremmfaria/alexa-client";
const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lib = path.join(repo, "lib", "alexa-client");
const [mode, stageArg] = process.argv.slice(2);
if (!["prepare", "finalize"].includes(mode) || !stageArg) {
  fail("usage: stage-lib.mjs <prepare|finalize> <stage dir>");
  process.exit(2);
}
const stage = path.resolve(stageArg);
const stagedLib = path.join(stage, "lib", "alexa-client");
const installed = path.join(stage, "node_modules", ...NAME.split("/"));

if (!existsSync(path.join(lib, "dist", "index.js"))) {
  fail(`${lib}/dist/index.js missing: run npm run build first`);
  process.exit(1);
}

if (mode === "prepare") {
  mkdirSync(stagedLib, { recursive: true });
  cpSync(path.join(lib, "package.json"), path.join(stagedLib, "package.json"));
} else {
  if (!lstatExists(installed)) {
    fail(`${installed} missing after npm ci: is ${NAME} a root dependency?`);
    process.exit(1);
  }
  rmSync(installed, { recursive: true, force: true });
  mkdirSync(installed, { recursive: true });
  cpSync(path.join(lib, "package.json"), path.join(installed, "package.json"));
  const dist = path.join(lib, "dist");
  cpSync(dist, path.join(installed, "dist"), { recursive: true, filter: excludeIdentity(dist) });
  rmSync(path.join(stage, "lib"), { recursive: true, force: true });
  if (lstatSync(installed).isSymbolicLink()) {
    fail(`${installed} is still a link`);
    process.exit(1);
  }
  // Fail the staging step, not the first user, when the copied package does not resolve.
  const resolved = createRequire(path.join(stage, "package.json")).resolve(NAME);
  process.stdout.write(`staged ${NAME} as a copy: ${path.relative(stage, resolved)}\n`);
}

function lstatExists(p) {
  try {
    lstatSync(p);
    return true;
  } catch {
    return false;
  }
}

function fail(message) {
  process.stderr.write(`${message}\n`);
}
