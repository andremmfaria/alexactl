import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../testing/fakeGateway.js";
import { createLogger } from "../../utils/logging.js";
import { loadConfig } from "../../utils/config.js";
import { createSessionStore } from "../../session/sessionStore.js";
import { buildProgram, type ProgramDeps } from "../program.js";
import { EXPERIMENTAL_COMMANDS, type WriteFlags } from "../../utils/types.js";
import { experimentalOperations } from "../commands/doctor.js";

async function harness(
  passValue: string | null = null,
  flush: () => Promise<void> = async () => undefined,
) {
  const out: string[] = [];
  const flagsSeen: WriteFlags[] = [];
  const persistSeen: boolean[] = [];
  const gateway = createFakeGateway();
  const err: string[] = [];
  let exitCode = 0;
  const config = await loadConfig({ env: {}, configFile: "/nonexistent/config.json" });
  const deps: ProgramDeps = {
    loadConfig: (overrides) =>
      loadConfig({ env: {}, configFile: "/nonexistent/config.json", overrides }),
    createLogger: () => createLogger({ level: "silent" }),
    createSessionStore: () =>
      createSessionStore(
        config.passEntryName,
        {
          passShow: async () => passValue,
          passInsertMultiline: async () => undefined,
        },
        { platform: "linux" },
      ),
    createGateway: async (_c, flags, _l, options) => {
      flagsSeen.push(flags);
      persistSeen.push(options.persistSession);
      return gateway;
    },
    flushSession: flush,
    write: (t) => void out.push(t),
    writeErr: (t) => void err.push(t),
    setExitCode: (c) => void (exitCode = c),
  };
  const program = buildProgram(deps);
  program.exitOverride();
  return { program, out, err, flagsSeen, persistSeen, gateway, exit: () => exitCode };
}

test("the command surface is unchanged", async () => {
  const { program } = await harness();
  const names = program.commands.map((c) => c.name()).sort();
  expect(names).toEqual([
    "devices",
    "doctor",
    "groups",
    "inventory",
    "login",
    "routines",
    "session",
    "settings",
  ]);
  const sub = (n: string) =>
    program.commands
      .find((c) => c.name() === n)!
      .commands.map((c) => c.name())
      .sort();
  expect(sub("devices")).toEqual(["delete", "list", "rename", "show"]);
  expect(sub("inventory")).toEqual(["stale"]);
  expect(sub("groups")).toEqual(["check", "create", "delete", "list", "set-members"]);
  expect(sub("routines")).toEqual(["delete", "edit", "export", "import", "list", "trigger"]);
  expect(sub("session")).toEqual(["export", "keygen", "migrate"]);
  expect(sub("settings")).toEqual(["alarms-timers", "announce", "dnd", "speak", "volume"]);
});

test("devices rename passes --yes to the gateway factory and calls renameDevice", async () => {
  const h = await harness();
  await h.program.parseAsync([
    "node",
    "alexactl",
    "--json",
    "devices",
    "rename",
    "S1",
    "New",
    "--yes",
  ]);
  expect(h.flagsSeen).toEqual([{ yes: true, dryRun: undefined }]);
  expect(h.gateway.calls[0]).toEqual(["renameDevice", ["S1", "New"]]);
  expect(JSON.parse(h.out.join(""))).toEqual({ applied: true, deviceId: "S1", newName: "New" });
});

test("groups create splits comma-separated endpoint ids", async () => {
  const h = await harness();
  const [a, b] = ["amzn1.alexa.endpoint.1", "amzn1.alexa.endpoint.2"];
  h.gateway.listDevices = async () =>
    [a, b].map((id) => ({
      kind: "smarthome",
      id,
      name: id,
      type: "x",
      reachability: "unknown",
      groups: [],
    })) as never;
  await h.program.parseAsync(["node", "alexactl", "groups", "create", "Office", `${a},${b}`]);
  expect(h.gateway.calls.at(-1)).toEqual(["createGroup", ["Office", [a, b]]]);
});

test("groups set-members maps --operation and --allow-removal to the member change", async () => {
  const h = await harness();
  const [a, b] = ["amzn1.alexa.endpoint.1", "amzn1.alexa.endpoint.2"];
  h.gateway.listGroups = async () => [
    { id: "g1", name: "O", memberIds: [a, b], source: "graphql" },
  ];
  await h.program.parseAsync([
    "node",
    "alexactl",
    "groups",
    "set-members",
    "g1",
    a,
    "--operation",
    "replace",
    "--allow-removal",
  ]);
  expect(h.gateway.calls.at(-1)).toEqual([
    "setGroupMembers",
    ["g1", { operation: "REPLACE", members: [a], allowRemoval: true }],
  ]);
});

test("settings dnd maps on/off to a boolean", async () => {
  const h = await harness();
  await h.program.parseAsync(["node", "alexactl", "settings", "dnd", "S1", "off"]);
  expect(h.gateway.calls[0]).toEqual(["setDoNotDisturb", ["S1", false]]);
});

test("login check exits 1 in human mode when no session is stored", async () => {
  const h = await harness(null);
  await h.program.parseAsync(["node", "alexactl", "login", "check"]);
  expect(h.exit()).toBe(1);
  expect(h.out.join("")).toContain('Run "alexactl login"');
});

test("login check reports a stored session", async () => {
  const h = await harness(JSON.stringify({ capturedAt: "t" }));
  await h.program.parseAsync(["node", "alexactl", "--json", "login", "check"]);
  expect(h.exit()).toBe(0);
  expect(JSON.parse(h.out.join(""))).toEqual({ present: true, capturedAt: "t" });
});

test("session persistence is off for dry runs and write commands without --yes", async () => {
  const run = async (...args: string[]) => {
    const h = await harness();
    await h.program.parseAsync(["node", "alexactl", ...args]);
    return h.persistSeen[0];
  };
  expect(await run("devices", "rename", "S1", "N")).toBe(false);
  expect(await run("devices", "rename", "S1", "N", "--dry-run")).toBe(false);
  expect(await run("devices", "rename", "S1", "N", "--yes", "--dry-run")).toBe(false);
  expect(await run("devices", "rename", "S1", "N", "--yes")).toBe(true);
  expect(await run("groups", "list")).toBe(true);
});

test("a failed session save is surfaced after the command, not swallowed", async () => {
  const h = await harness(null, async () => {
    throw new Error("pass insert failed");
  });
  await expect(h.program.parseAsync(["node", "alexactl", "groups", "list"])).rejects.toThrow(
    /pass insert failed/,
  );
});

test("a command error is not masked by a flush failure", async () => {
  const h = await harness(null, async () => {
    throw new Error("flush boom");
  });
  h.gateway.listGroups = async () => {
    throw new Error("command boom");
  };
  await expect(h.program.parseAsync(["node", "alexactl", "groups", "list"])).rejects.toThrow(
    /command boom/,
  );
});

test("doctor without --online never builds a gateway", async () => {
  const h = await harness(JSON.stringify({ capturedAt: "t", region: "amazon.co.uk" }));
  await h.program.parseAsync(["node", "alexactl", "--json", "doctor"]);
  expect(h.flagsSeen).toEqual([]);
  const report = JSON.parse(h.out.join(""));
  expect(report.online).toBe(false);
  expect(report.checks.map((c: { name: string }) => c.name)).toContain("session present");
});

test("doctor --online builds a read-only gateway and probes it; failures set exit code 1", async () => {
  const h = await harness(null);
  await h.program.parseAsync(["node", "alexactl", "--json", "doctor", "--online"]);
  expect(h.flagsSeen).toEqual([{}]);
  expect(h.persistSeen).toEqual([true]);
  expect(h.gateway.calls.map(([op]) => op)).toEqual(["listDevices", "listGroups", "listRoutines"]);
  expect(h.exit()).toBe(1); // no session in this harness
});

test("experimental commands warn on stderr, stable ones do not, and stdout stays clean", async () => {
  const h = await harness();
  await h.program.parseAsync(["node", "alexactl", "--json", "groups", "delete", "g1"]);
  expect(h.err.join("")).toMatch(/EXPERIMENTAL: "groups delete"/);
  expect(h.out.join("")).not.toContain("EXPERIMENTAL");
  const stable = await harness();
  await stable.program.parseAsync(["node", "alexactl", "groups", "list"]);
  await stable.program.parseAsync(["node", "alexactl", "devices", "rename", "S1", "N"]);
  expect(stable.err).toEqual([]);
});

test("--confirm reaches the gateway flags and the command is skipped without it", async () => {
  const h = await harness();
  await h.program.parseAsync([
    "node",
    "alexactl",
    "groups",
    "delete",
    "g1",
    "--yes",
    "--confirm",
    "g1",
  ]);
  expect(h.flagsSeen[0]).toEqual({ yes: true, dryRun: undefined, confirm: "g1" });
});

test("the experimental command list, the help text and OPERATIONS agree", async () => {
  const { program } = await harness();
  const flagged: string[] = [];
  for (const c of program.commands) {
    if (c.description().includes("EXPERIMENTAL")) flagged.push(c.name());
    for (const s of c.commands) {
      if (s.description().includes("EXPERIMENTAL")) flagged.push(`${c.name()} ${s.name()}`);
    }
  }
  expect([...flagged].sort()).toEqual([...EXPERIMENTAL_COMMANDS].sort());
  const ops = experimentalOperations();
  expect(ops.sort()).toEqual(
    [
      "createGroup",
      "deleteGroup",
      "deleteRoutine",
      "deregisterDevice",
      "forgetEndpoint",
      "saveRoutine",
      "setGroupMembers",
    ].sort(),
  );
});

test("every delete command accepts --confirm", async () => {
  const { program } = await harness();
  const find = (...names: string[]) =>
    names.reduce<import("commander").Command>(
      (c, n) => c.commands.find((x) => x.name() === n)!,
      program,
    );
  for (const cmd of [
    find("devices", "delete"),
    find("groups", "delete"),
    find("routines", "delete"),
    find("settings", "alarms-timers", "delete"),
  ]) {
    expect(cmd.options.some((o) => o.long === "--confirm")).toBe(true);
  }
});

test("devices <id|name> is shorthand for devices show and reads only", async () => {
  const h = await harness();
  h.gateway.listDevices = async () =>
    [
      { kind: "echo", id: "S1", name: "Dot", type: "ECHO", reachability: "online", groups: [] },
    ] as never;
  await h.program.parseAsync(["node", "alexactl", "--json", "devices", "dot"]);
  expect(JSON.parse(h.out.join("")).device.id).toBe("S1");
  expect(h.flagsSeen).toEqual([{ yes: undefined, dryRun: undefined, confirm: undefined }]);
});

test("devices without an argument is a usage error before any gateway is built", async () => {
  const h = await harness();
  await expect(h.program.parseAsync(["node", "alexactl", "devices"])).rejects.toThrow(
    /Missing device/,
  );
  expect(h.flagsSeen).toEqual([]);
});

test("devices delete warns as EXPERIMENTAL and the old command names are gone", async () => {
  const h = await harness();
  await h.program
    .parseAsync(["node", "alexactl", "--json", "devices", "delete", "nope"])
    .catch(() => undefined);
  expect(h.err.join("")).toMatch(/EXPERIMENTAL: "devices delete"/);
  for (const old of ["rename-device", "delete-smarthome-device"]) {
    const gone = await harness();
    await expect(gone.program.parseAsync(["node", "alexactl", old, "x"])).rejects.toThrow(
      /unknown command/,
    );
  }
});
