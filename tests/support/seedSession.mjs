// Writes a fake session into session.enc through the BUILT FileSecretStore, so the end to end
// tests start from a stored session without any login. Usage:
//   node seedSession.mjs <distDir> <configDir> <keyFile> <sessionJson>
// No network is involved; this is a local file write only.
import path from "node:path";
import { pathToFileURL } from "node:url";

const [distDir, configDir, keyFile, input] = process.argv.slice(2);
if (!distDir || !configDir || !keyFile || !input)
  throw new Error("usage: seedSession <dist> <configDir> <keyFile> <sessionJson>");

const load = (rel) => import(pathToFileURL(path.join(distDir, rel)).href);
const { FileSecretStore } = await load("session/fileSecretStore.js");
const { keyFileProvider } = await load("session/keyProvider.js");

const keys = keyFileProvider({ ALEXACTL_SESSION_KEY_FILE: keyFile });
if (!keys) throw new Error("key file provider unavailable");
const store = new FileSecretStore(path.join(configDir, "session.enc"), keys);
await store.set(JSON.stringify(JSON.parse(input)));
