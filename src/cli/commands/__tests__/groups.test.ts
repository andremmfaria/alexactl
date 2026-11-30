import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { UsageError } from "../../../utils/errors.js";
import { SkipReason } from "../../../utils/types.js";
import { createRenderer } from "../../render.js";
import * as groups from "../groups.js";

const E = (n: number) => `amzn1.alexa.endpoint.0000000${n}`;
const ECHO = '{"dsn":"G000","deviceType":"A0000"}';
const device = (id: string) => ({
  kind: "smarthome",
  id,
  name: id,
  type: "LIGHT",
  reachability: "unknown",
  groups: [],
});
const office = { id: "g1", name: "Office", memberIds: [E(1), ECHO], source: "graphql" };

function ctx(overrides = {}) {
  const out: string[] = [];
  const gateway = createFakeGateway({
    listDevices: () => [E(1), E(2), E(3)].map(device),
    listGroups: () => [office],
    ...overrides,
  });
  return {
    out,
    gateway,
    ctx: { gateway, render: createRenderer({ json: true, write: (t) => void out.push(t) }) },
  };
}
const ops = (g: { calls: Array<[string, unknown[]]> }) => g.calls.map(([op]) => op);

test("listGroups normalizes the gateway groups", async () => {
  const { ctx: c } = ctx({
    listGroups: () => [{ id: "g1", name: "Kitchen", memberIds: ["a1", "a2"], source: "graphql" }],
  });
  expect(await groups.listGroups(c)).toEqual([
    { id: "g1", name: "Kitchen", memberIds: ["a1", "a2"], source: "graphql" },
  ]);
});

test("checkGroupIntegrity reads groups and devices only and reports the dangling member", async () => {
  const {
    ctx: c,
    gateway,
    out,
  } = ctx({
    listGroups: () => [
      { id: "g1", name: "Office", memberIds: [E(1), E(9)], source: "graphql" },
      { id: "g2", name: "Other", memberIds: [E(2)], source: "graphql" },
    ],
  });
  const result = await groups.checkGroupIntegrity(c);
  expect(result.groups[0]).toMatchObject({ id: "g1", dangling: [E(9)] });
  expect(result.summary.clean).toBe(false);
  expect(result).not.toHaveProperty("probes");
  expect(ops(gateway).sort()).toEqual(["listDevices", "listGroups"]);
  expect(JSON.parse(out.join("")).summary.danglingMembers).toBe(1);
});

test("checkGroupIntegrity --probe sends no request and says no by-id read is known", async () => {
  const { ctx: c, gateway } = ctx({
    listGroups: () => [{ id: "g1", name: "Office", memberIds: [E(9)], source: "graphql" }],
  });
  const result = await groups.checkGroupIntegrity(c, { probe: true });
  expect(result.probes).toEqual([
    { id: E(9), result: "unsupported", detail: expect.stringContaining("nothing was requested") },
  ]);
  expect(ops(gateway).sort()).toEqual(["listDevices", "listGroups"]);
});

test("checkGroupIntegrity --filter limits the groups and prints a human table", async () => {
  const out: string[] = [];
  const gateway = createFakeGateway({
    listDevices: () => [E(1)].map(device),
    listGroups: () => [
      { id: "g1", name: "Office", memberIds: [E(1), E(9)], source: "graphql" },
      { id: "g2", name: "Kitchen", memberIds: [E(1)], source: "graphql" },
    ],
  });
  const render = createRenderer({ json: false, write: (t) => void out.push(t), color: false });
  const result = await groups.checkGroupIntegrity(
    { gateway, render },
    { probe: true, filter: "name:Office" },
  );
  expect(result.groups.map((g) => g.id)).toEqual(["g1"]);
  const text = out.join("");
  expect(text).toMatch(/^id\s+name\s+members\s+dangling/m);
  expect(text).toContain("Findings exist (exit code 1).");
  expect(text).toContain(`probe ${E(9)}: unsupported`);
});

test("createGroup reports a skipped dry-run with the planned request, not applied", async () => {
  const { ctx: c, out } = ctx({
    createGroup: () => ({
      applied: false,
      reason: SkipReason.DryRun,
      preview: [{ method: "POST", path: "/nexus/v1/graphql", data: "{}", experimental: true }],
    }),
  });
  expect(await groups.createGroup(c, "Office", [E(1)])).toEqual({ applied: false });
  expect(JSON.parse(out.join(""))).toMatchObject({
    applied: false,
    reason: "Dry run (pass --yes to apply).",
    request: { path: "/nexus/v1/graphql", experimental: true },
  });
});

test("createGroup applies and passes name and endpoint ids to the gateway", async () => {
  const { ctx: c, gateway } = ctx({ createGroup: () => ({ applied: true, result: { ok: true } }) });
  expect(await groups.createGroup(c, "Office", [E(1), E(2)])).toEqual({
    applied: true,
    result: { ok: true },
  });
  expect(gateway.calls.at(-1)).toEqual(["createGroup", ["Office", [E(1), E(2)]]]);
});

test("createGroup refuses applianceIds, unknown endpoints and an empty list without writing", async () => {
  const { ctx: c, gateway } = ctx();
  await expect(groups.createGroup(c, "x", ["SKILL_x#a"])).rejects.toThrow(/endpoint ids/);
  await expect(groups.createGroup(c, "x", [E(9)])).rejects.toThrow(/Not known endpoint ids/);
  await expect(groups.createGroup(c, "x", [])).rejects.toBeInstanceOf(UsageError);
  expect(ops(gateway)).not.toContain("createGroup");
});

test("setGroupMembers defaults to ADD and sends only the new ids", async () => {
  const { ctx: c, gateway } = ctx();
  await groups.setGroupMembers(c, "g1", [E(1), E(2)]);
  expect(gateway.calls.at(-1)).toEqual([
    "setGroupMembers",
    ["g1", { operation: "ADD", members: [E(2)], allowRemoval: undefined }],
  ]);
});

test("setGroupMembers dry run output shows what is added and removed and the planned requests", async () => {
  const { ctx: c, out } = ctx({
    setGroupMembers: () => ({
      applied: false,
      reason: SkipReason.DryRun,
      preview: [
        { method: "POST", path: "/nexus/v1/graphql", experimental: true },
        { method: "POST", path: "/nexus/v1/graphql", experimental: true },
      ],
    }),
  });
  await groups.setGroupMembers(c, "g1", [E(2), E(3)]);
  const printed = JSON.parse(out.join(""));
  expect(printed).toMatchObject({
    applied: false,
    groupId: "g1",
    operation: "ADD",
    added: [E(2), E(3)],
  });
  expect(printed.requests).toHaveLength(2);
});

test("setGroupMembers REPLACE refuses to drop the Echo member and then allows it with the flag", async () => {
  const { ctx: c, gateway } = ctx();
  await expect(groups.setGroupMembers(c, "g1", [E(1)], { operation: "REPLACE" })).rejects.toThrow(
    /removes the Echo from the room/,
  );
  expect(ops(gateway)).not.toContain("setGroupMembers");
  await groups.setGroupMembers(c, "g1", [E(1)], { operation: "REPLACE", allowRemoval: true });
  expect(gateway.calls.at(-1)![1][1]).toMatchObject({ operation: "REPLACE", members: [E(1)] });
});

test("setGroupMembers with nothing to change sends no write", async () => {
  const { ctx: c, gateway, out } = ctx();
  expect(await groups.setGroupMembers(c, "g1", [E(1)])).toEqual({ applied: false });
  expect(ops(gateway)).not.toContain("setGroupMembers");
  expect(JSON.parse(out.join("")).reason).toBe("Nothing to change.");
});

test("setGroupMembers needs an existing group and known endpoints for new members", async () => {
  const { ctx: c } = ctx();
  await expect(groups.setGroupMembers(c, "nope", [E(2)])).rejects.toThrow(/No group found/);
  await expect(groups.setGroupMembers(c, "g1", [E(9)])).rejects.toThrow(/Not known endpoint ids/);
});

test("deleteGroup reports the destructive refusal", async () => {
  const { ctx: c, out } = ctx({
    deleteGroup: () => ({ applied: false, reason: SkipReason.DestructiveNeedsYes, preview: [] }),
  });
  expect((await groups.deleteGroup(c, "g1")).applied).toBe(false);
  expect(JSON.parse(out.join("")).reason).toBe("Destructive operation requires --yes.");
});

test("deleteGroup applies", async () => {
  const { ctx: c, gateway } = ctx();
  expect((await groups.deleteGroup(c, "g1")).applied).toBe(true);
  expect(gateway.calls[0]).toEqual(["deleteGroup", ["g1"]]);
});
