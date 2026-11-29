// Prints the decrypted stored session as JSON, read through the BUILT FileSecretStore. Usage:
//   node readSession.mjs <distDir> <configDir> <keyFile>
// Local file read only; the output is for the test process, never for logs.
import path from "node:path";
import { pathToFileURL } from "node:url";

const [distDir, configDir, keyFile] = process.argv.slice(2);
if (!distDir || !configDir || !keyFile)
  throw new Error("usage: readSession <dist> <configDir> <keyFile>");

const load = (rel) => import(pathToFileURL(path.join(distDir, rel)).href);
const { FileSecretStore } = await load("session/fileSecretStore.js");
const { keyFileProvider } = await load("session/keyProvider.js");

const keys = keyFileProvider({ ALEXACTL_SESSION_KEY_FILE: keyFile });
if (!keys) throw new Error("key file provider unavailable");
const store = new FileSecretStore(path.join(configDir, "session.enc"), keys);
process.stdout.write((await store.get()) ?? "null");
