// Proves that @andremmfaria/alexa-client resolves and loads from inside an installed or staged
// alexactl tree, i.e. from the bundled copy and not from a registry (D8, T1.5).
//   node packaging/verify-lib.mjs <dir holding alexactl's package.json>
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

const dir = process.argv[2];
if (!dir) {
  process.stderr.write("usage: verify-lib.mjs <alexactl package dir>\n");
  process.exit(2);
}
const require = createRequire(path.join(path.resolve(dir), "package.json"));
for (const specifier of ["@andremmfaria/alexa-client", "@andremmfaria/alexa-client/spec"]) {
  const file = require.resolve(specifier);
  if (!file.includes(`${path.sep}node_modules${path.sep}`)) {
    process.stderr.write(`${specifier} resolved outside node_modules: ${file}\n`);
    process.exit(1);
  }
  const mod = await import(pathToFileURL(file).href);
  process.stdout.write(`${specifier} loads: ${Object.keys(mod).join(", ")}\n`);
}
// D-026: the identity ladder must not ship in any packaged tree.
// The main specifier resolves to <pkg>/dist/index.js.
const identityDir = path.join(
  path.dirname(require.resolve("@andremmfaria/alexa-client")),
  "identity",
);
if (existsSync(identityDir)) {
  process.stderr.write(`${identityDir} must not be packaged (D-026)\n`);
  process.exit(1);
}
process.stdout.write("no dist/identity in the packaged library\n");
