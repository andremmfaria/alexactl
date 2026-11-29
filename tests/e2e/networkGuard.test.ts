import { spawnSync } from "node:child_process";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { expect, test } from "@jest/globals";

// The preload is the safety net of the whole e2e suite, so it is tested directly: any way out to a
// host it does not know must kill the process loudly, never reach the network.
const preload = pathToFileURL(path.join(process.cwd(), "tests", "support", "networkMock.mjs")).href;

function runGuarded(script: string) {
  return spawnSync(process.execPath, ["--input-type=module", "-e", script], {
    env: { ...process.env, NODE_OPTIONS: `--import=${preload}` },
    encoding: "utf8",
    timeout: 30_000,
  });
}

test("an https request to an unknown host is blocked with exit 97", () => {
  const run = runGuarded(
    'import https from "node:https"; https.get("https://example.com/").end(); await new Promise((r) => setTimeout(r, 2000));',
  );
  expect(run.status).toBe(97);
  expect(run.stderr).toContain("ALEXACTL_E2E_NETWORK_GUARD");
  expect(run.stderr).toContain("example.com");
});

test("a raw socket connection is blocked with exit 97", () => {
  const run = runGuarded(
    'import net from "node:net"; net.connect(80, "127.0.0.1"); await new Promise((r) => setTimeout(r, 2000));',
  );
  expect(run.status).toBe(97);
  expect(run.stderr).toContain("ALEXACTL_E2E_NETWORK_GUARD");
});

test("a DNS lookup is blocked with exit 97", () => {
  const run = runGuarded(
    'import dns from "node:dns"; dns.lookup("example.com", () => {}); await new Promise((r) => setTimeout(r, 2000));',
  );
  expect(run.status).toBe(97);
  expect(run.stderr).toContain("ALEXACTL_E2E_NETWORK_GUARD");
});
