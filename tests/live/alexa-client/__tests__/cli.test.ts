import { describe, expect, test } from "@jest/globals";
import { main, type CliIo, type LiveWiring } from "../cli.js";
import { documentTable } from "../documents.js";
import { MemoryIdentityStore } from "../memoryIdentityStore.js";

function io(env: NodeJS.ProcessEnv = {}) {
  const lines: string[] = [];
  let connects = 0;
  const cliIo: CliIo = {
    env,
    print: (l) => lines.push(l),
    clock: { now: () => 0, sleep: () => Promise.resolve() },
    repoRoot: "/nonexistent-repo",
    connect: () => {
      connects += 1;
      return Promise.reject(new Error("a test must never open a session"));
    },
    dryHost: "alexa.amazon.co.uk",
    dryStore: new MemoryIdentityStore(),
  };
  return { cliIo, lines, connects: () => connects };
}

describe("opt in", () => {
  test("no arguments prints usage and does nothing", async () => {
    const t = io({});
    expect(await main([], t.cliIo)).toBe(0);
    expect(t.lines.join("\n")).toContain("usage:");
    expect(t.connects()).toBe(0);
  });

  test("--send without ALEXACTL_LIVE_CLIENT=1 is skipped and never connects", async () => {
    const t = io({});
    expect(await main(["--doc", "listEndpoints", "--send"], t.cliIo)).toBe(0);
    expect(t.lines.join("\n")).toContain("skipped");
    expect(t.connects()).toBe(0);
  });

  test("the flag alone, without --send, does not connect", async () => {
    const t = io({ ALEXACTL_LIVE_CLIENT: "1" });
    expect(await main(["--doc", "listEndpoints"], t.cliIo)).toBe(0);
    expect(t.connects()).toBe(0);
  });

  test("--send with CI set is refused", async () => {
    const t = io({ ALEXACTL_LIVE_CLIENT: "1", CI: "true" });
    expect(await main(["--doc", "listEndpoints", "--send"], t.cliIo)).toBe(2);
    expect(t.connects()).toBe(0);
  });

  test("a mutation document by name is refused even with every gate open, before a session opens", async () => {
    const t = io({ ALEXACTL_LIVE_CLIENT: "1" });
    const wiring = (): Promise<LiveWiring> => Promise.reject(new Error("no session"));
    expect(documentTable().has("deregisterEndpoint")).toBe(true);
    const code = await main(["--doc", "deregisterEndpoint", "--dry"], {
      ...t.cliIo,
      connect: wiring,
    });
    expect(code).toBe(1);
    expect(t.lines.join("\n")).toContain("refused: not-a-query");
  });
});

describe("dry", () => {
  test("lists the request without a session and without the env flag", async () => {
    const t = io({});
    const code = await main(
      ["--doc", "listEndpoints", "--dry", "--vars", '{"endpointId":"amzn1.alexa.endpoint.XYZ987"}'],
      t.cliIo,
    );
    expect(code).toBe(0);
    const out = t.lines.join("\n");
    expect(out).toContain("dry run: nothing is sent");
    expect(out).toContain("request: POST https://alexa.amazon.co.uk/nexus/v1/graphql");
    expect(out).toContain("operation: listEndpoints kind=query");
    expect(t.connects()).toBe(0);
  });

  test("bad vars and unknown documents are usage errors", async () => {
    expect(await main(["--doc", "listEndpoints", "--dry", "--vars", "[1]"], io().cliIo)).toBe(2);
    expect(await main(["--doc", "nope", "--dry"], io().cliIo)).toBe(2);
    expect(await main(["--dry", "--send", "--doc", "listEndpoints"], io().cliIo)).toBe(2);
  });
});
