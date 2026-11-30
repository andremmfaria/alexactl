import { expect, test } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Writable } from "node:stream";
import { RemoteLibAdapter } from "../adapters/remoteLib.js";
import { createGateway } from "../createGateway.js";
import { statefulRemote, type Behaviour } from "../../testing/statefulRemote.js";
import { ResponseShapeError, UsageError, VerificationFailedError } from "../../utils/errors.js";
import { createLogger } from "../../utils/logging.js";
import type { PortableRoutine, WriteFlags } from "../../utils/types.js";

// End to end through the real decorator stack and the real adapters, against an offline simulator.
// Everything here is UNVERIFIED against Amazon: it proves the wiring and the safety behaviour.
const E1 = "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000001";
const E2 = "amzn1.alexa.endpoint.00000000-0000-0000-0000-000000000002";
const G1 = "amzn1.alexa.endpointGroup.1";

function setup(behaviour: Behaviour, flags: WriteFlags) {
  const sim = statefulRemote(behaviour);
  sim.endpoints.push(E1, E2);
  sim.groups.push({ id: G1, name: "Office", members: [E1] });
  sim.routines.push({
    automationId: "amzn1.alexa.automation.keep",
    name: "Old",
    status: "ENABLED",
  });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-e2e-"));
  const adapter = new RemoteLibAdapter(sim.remote);
  const gateway = createGateway(
    { minRequestIntervalMs: 100, retryAttempts: 1, retryBaseMs: 0, verifyDelayMs: 0 },
    {
      adapter,
      plan: adapter.plan,
      logger: createLogger({
        level: "silent",
        stream: new Writable({ write: (_c, _e, cb) => cb() }),
      }),
      flags,
      snapshotDir: path.join(dir, "snapshots"),
      auditFile: path.join(dir, "audit.jsonl"),
      limiter: { schedule: (fn) => fn() },
      sleep: async () => undefined,
    },
  );
  const audit = () => {
    const file = path.join(dir, "audit.jsonl");
    return fs.existsSync(file)
      ? fs
          .readFileSync(file, "utf8")
          .trim()
          .split("\n")
          .map((l) => JSON.parse(l) as Record<string, unknown>)
      : [];
  };
  const snapshots = () =>
    fs.existsSync(path.join(dir, "snapshots")) ? fs.readdirSync(path.join(dir, "snapshots")) : [];
  return { sim, gateway, audit, snapshots };
}

const routine = (text = "hi"): PortableRoutine => ({
  name: "Say hi",
  status: "DISABLED",
  triggers: [{ skillId: null, type: "CustomUtterance", payload: { utterance: "hi" } }],
  sequence: {
    kind: "action",
    type: "Alexa.Speak",
    skillId: null,
    operationPayload: { textToSpeak: text },
  },
});

test("forget: success is verified by re-read, snapshotted and audited", async () => {
  const t = setup("applies", { yes: true, confirm: E1 });
  await expect(t.gateway.forgetEndpoint(E1)).resolves.toEqual({ applied: true, result: undefined });
  expect(t.sim.endpoints).toEqual([E2]);
  expect(t.snapshots()).toHaveLength(1);
  expect(t.audit().map((e) => [e["operation"], e["target"], e["outcome"]])).toEqual([
    ["forgetEndpoint", E1, "applied"],
  ]);
});

test("forget: a GraphQL error on HTTP 200 fails, nothing is removed and nothing is audited as applied", async () => {
  const t = setup("graphql-error", { yes: true, confirm: E1 });
  await expect(t.gateway.forgetEndpoint(E1)).rejects.toBeInstanceOf(ResponseShapeError);
  expect(t.sim.endpoints).toEqual([E1, E2]);
  expect(t.audit().map((e) => e["outcome"])).toEqual(["error"]);
});

test("forget: a success answer that changed nothing is reported as VerificationFailed and audited", async () => {
  const t = setup("noop", { yes: true, confirm: E1 });
  const err = await t.gateway.forgetEndpoint(E1).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(VerificationFailedError);
  expect(t.audit().map((e) => e["outcome"])).toEqual(["verification_failed"]);
});

const DOT = { serial: "G000DOT1", name: "Old Dot", deviceType: "A3S5BH2HU6VAYF" };

test("deregister: an Echo device is removed by serial, verified by re-read, snapshotted and audited", async () => {
  const t = setup("applies", { yes: true, confirm: DOT.serial });
  t.sim.echoes.push(DOT, { serial: "G000KEEP", name: "Keep", deviceType: "A3S5BH2HU6VAYF" });
  await expect(t.gateway.deregisterDevice(DOT.serial, DOT.deviceType)).resolves.toEqual({
    applied: true,
    result: undefined,
  });
  expect(t.sim.echoes.map((e) => e.serial)).toEqual(["G000KEEP"]);
  expect(t.sim.writes).toEqual([
    [
      "DELETE",
      "/api/devices/device/G000DOT1?deviceType=A3S5BH2HU6VAYF",
      { deviceType: "A3S5BH2HU6VAYF" },
    ],
  ]);
  expect(t.snapshots()).toHaveLength(1);
  expect(t.audit().map((e) => [e["operation"], e["target"], e["outcome"]])).toEqual([
    ["deregisterDevice", DOT.serial, "applied"],
  ]);
});

test("deregister: a success answer that changed nothing is VerificationFailed, and a wrong confirm sends nothing", async () => {
  const noop = setup("noop", { yes: true, confirm: DOT.serial });
  noop.sim.echoes.push(DOT);
  const err = await noop.gateway
    .deregisterDevice(DOT.serial, DOT.deviceType)
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(VerificationFailedError);
  expect(noop.audit().map((e) => e["outcome"])).toEqual(["verification_failed"]);

  const unconfirmed = setup("applies", { yes: true, confirm: "wrong" });
  unconfirmed.sim.echoes.push(DOT);
  await expect(
    unconfirmed.gateway.deregisterDevice(DOT.serial, DOT.deviceType),
  ).resolves.toMatchObject({ applied: false, reason: "destructive_needs_confirm" });
  expect(unconfirmed.sim.writes).toEqual([]);
  expect(unconfirmed.snapshots()).toEqual([]);
});

test("deregister: the dry run previews the DELETE request and sends nothing", async () => {
  const t = setup("applies", { yes: true, dryRun: true, confirm: DOT.serial });
  t.sim.echoes.push(DOT);
  await expect(t.gateway.deregisterDevice(DOT.serial, DOT.deviceType)).resolves.toMatchObject({
    applied: false,
    preview: [
      {
        method: "DELETE",
        path: "/api/devices/device/G000DOT1?deviceType=A3S5BH2HU6VAYF",
        experimental: true,
      },
    ],
  });
  expect(t.sim.writes).toEqual([]);
});

test("dry run and a missing --yes skip every write: no request, snapshot or audit entry", async () => {
  for (const flags of [{}, { dryRun: true, yes: true, confirm: E1 }]) {
    const t = setup("applies", flags);
    const outcome = await t.gateway.forgetEndpoint(E1);
    expect(outcome).toMatchObject({ applied: false });
    await t.gateway.createGroup("X", [E1]);
    await t.gateway.saveRoutine({ routine: routine() });
    expect(t.sim.writes).toEqual([]);
    expect(t.snapshots()).toEqual([]);
    expect(t.audit()).toEqual([]);
  }
});

test("--yes without the exact --confirm id sends nothing, for device, group and routine deletes", async () => {
  for (const confirm of [undefined, "wrong"]) {
    const t = setup("applies", { yes: true, confirm });
    const results = [
      await t.gateway.forgetEndpoint(E1),
      await t.gateway.deleteGroup(G1),
      await t.gateway.deleteRoutine("amzn1.alexa.automation.keep"),
    ];
    for (const r of results) {
      expect(r).toMatchObject({ applied: false, reason: "destructive_needs_confirm" });
    }
    expect(t.sim.writes).toEqual([]);
    expect(t.snapshots()).toEqual([]);
  }
});

test("group: ADD one id per call is verified, a no-op answer is caught", async () => {
  const ok = setup("applies", { yes: true });
  await ok.gateway.setGroupMembers(G1, { operation: "ADD", members: [E2] });
  expect(ok.sim.groups[0]!.members).toEqual([E1, E2]);
  expect(ok.snapshots()).toHaveLength(1);
  const noop = setup("noop", { yes: true });
  await expect(
    noop.gateway.setGroupMembers(G1, { operation: "ADD", members: [E2] }),
  ).rejects.toBeInstanceOf(VerificationFailedError);
});

test("group: REPLACE that would drop a member is refused before any request", async () => {
  const t = setup("applies", { yes: true });
  await expect(
    t.gateway.setGroupMembers(G1, { operation: "REPLACE", members: [E2] }),
  ).rejects.toBeInstanceOf(UsageError);
  expect(t.sim.writes).toEqual([]);
});

test("group: delete with confirm is verified and audited", async () => {
  const t = setup("applies", { yes: true, confirm: G1 });
  await t.gateway.deleteGroup(G1);
  expect(t.sim.groups).toEqual([]);
  expect(t.audit()[0]).toMatchObject({ operation: "deleteGroup", target: G1, outcome: "applied" });
});

test("routine: create is validated, posted once, verified by re-list and audited", async () => {
  const t = setup("applies", { yes: true });
  const outcome = await t.gateway.saveRoutine({ routine: routine() });
  expect(outcome).toMatchObject({ applied: true });
  expect(t.sim.writes.filter(([m]) => m === "POST")).toHaveLength(1);
  expect(t.sim.routines.map((r) => r.name)).toContain("Say hi");
  expect(t.audit()[0]).toMatchObject({ operation: "saveRoutine", target: "new", name: "Say hi" });
  expect(t.snapshots()).toEqual([]); // a create has nothing to record
});

test("routine: a 200 with a validation failure text is a failure and is not retried", async () => {
  const t = setup("graphql-error", { yes: true });
  await expect(t.gateway.saveRoutine({ routine: routine() })).rejects.toThrow(
    /Input failed to validate/,
  );
  expect(t.sim.writes.filter(([m]) => m === "POST")).toHaveLength(1);
});

test("routine: edit snapshots the original first, delete is confirm gated, snapshotted and verified", async () => {
  const t = setup("applies", { yes: true, confirm: "amzn1.alexa.automation.keep" });
  await t.gateway.saveRoutine({
    id: "amzn1.alexa.automation.keep",
    routine: { ...routine(), name: "Old" },
  });
  expect(t.snapshots()).toHaveLength(1);
  await t.gateway.deleteRoutine("amzn1.alexa.automation.keep");
  expect(t.snapshots()).toHaveLength(2);
  expect(t.sim.routines).toEqual([]);
});

test("routine: a silent no-op create is caught by the re-list", async () => {
  const t = setup("noop", { yes: true });
  await expect(t.gateway.saveRoutine({ routine: routine() })).rejects.toBeInstanceOf(
    VerificationFailedError,
  );
});

test("routine: an action on a lock is refused through the whole stack unless allowed", async () => {
  const t = setup("applies", { yes: true });
  await expect(
    t.gateway.saveRoutine({ routine: routine("unlock the front door") }),
  ).rejects.toThrow(/--allow-sensitive/);
  expect(t.sim.writes).toEqual([]);
  await t.gateway.saveRoutine({ routine: routine("unlock the front door"), allowSensitive: true });
  expect(t.sim.writes.length).toBe(1);
});
