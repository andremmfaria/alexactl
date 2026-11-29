import { expect, jest, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { VerificationFailedError } from "../../../utils/errors.js";
import { withVerifyAfterDelete } from "../verifyAfterWrite.js";

test("passes when the id is absent on both checks, waiting between them", async () => {
  const sleep = jest.fn<(ms: number) => Promise<void>>(async () => undefined);
  const fake = createFakeGateway({ listGroups: () => [{ id: "other", name: "x", memberIds: [] }] });
  const outcome = await withVerifyAfterDelete(fake, { delayMs: 3000, sleep }).deleteGroup("g1");
  expect(outcome).toEqual({ applied: true, result: undefined });
  expect(fake.calls.map(([op]) => op)).toEqual(["deleteGroup", "listGroups", "listGroups"]);
  expect(sleep).toHaveBeenCalledWith(3000);
});

test("throws VerificationFailedError when the id is still present", async () => {
  const fake = createFakeGateway({ listGroups: () => [{ id: "g1", name: "x", memberIds: [] }] });
  const gateway = withVerifyAfterDelete(fake, { delayMs: 0, sleep: async () => undefined });
  const err = await gateway.deleteGroup("g1").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(VerificationFailedError);
  expect((err as VerificationFailedError).operation).toBe("deleteGroup");
});

test("throws when the entity comes back after the delay", async () => {
  let listCalls = 0;
  const fake = createFakeGateway({
    listRoutines: () =>
      ++listCalls === 1 ? [] : [{ id: "r1", name: null, status: undefined, raw: {} }],
  });
  const gateway = withVerifyAfterDelete(fake, { delayMs: 10, sleep: async () => undefined });
  await expect(gateway.deleteRoutine("r1")).rejects.toBeInstanceOf(VerificationFailedError);
});

test("a forget that answered success but left the device in the list is reported, not applied", async () => {
  const smart = { kind: "smarthome", id: "amzn1.alexa.endpoint.1", name: "L", type: "x" };
  const fake = createFakeGateway({ listDevices: () => [smart] });
  const gateway = withVerifyAfterDelete(fake, { delayMs: 0, sleep: async () => undefined });
  const err = await gateway.forgetEndpoint("amzn1.alexa.endpoint.1").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(VerificationFailedError);
  expect((err as VerificationFailedError).observed).toMatch(
    /still present: amzn1\.alexa\.endpoint\.1/,
  );
});

test("a forgotten device that is restored before the delayed read is reported", async () => {
  let reads = 0;
  const smart = { kind: "smarthome", id: "amzn1.alexa.endpoint.1", name: "L", type: "x" };
  const sleeps: number[] = [];
  const fake = createFakeGateway({ listDevices: () => (++reads === 1 ? [] : [smart]) });
  const gateway = withVerifyAfterDelete(fake, {
    delayMs: 60000,
    sleep: async (ms) => void sleeps.push(ms),
  });
  await expect(gateway.forgetEndpoint("amzn1.alexa.endpoint.1")).rejects.toBeInstanceOf(
    VerificationFailedError,
  );
  expect(sleeps).toEqual([60000]);
  expect(reads).toBe(2);
});

const E = (n: number) => `amzn1.alexa.endpoint.0000000${n}`;
const grp = (memberIds: string[], name = "Office") => ({
  id: "g1",
  name,
  memberIds,
  source: "graphql",
});

test("createGroup is verified by re-reading: success with no such group is a failure", async () => {
  const gone = createFakeGateway({ listGroups: () => [] });
  const err = await withVerifyAfterDelete(gone, { delayMs: 0 })
    .createGroup("Office", [E(1)])
    .catch((e: unknown) => e);
  expect(err).toBeInstanceOf(VerificationFailedError);
  expect((err as VerificationFailedError).observed).toBe("no group with that name");

  const ok = createFakeGateway({ listGroups: () => [grp([E(1), E(2)])] });
  await withVerifyAfterDelete(ok, { delayMs: 0 }).createGroup("Office", [E(1)]);
  expect(ok.calls.map(([op]) => op)).toEqual(["createGroup", "listGroups", "listGroups"]);
});

test("a member change that answered success but changed nothing is a silent no-op, reported", async () => {
  const unchanged = createFakeGateway({ listGroups: () => [grp([E(1)])] });
  const gateway = withVerifyAfterDelete(unchanged, { delayMs: 0 });
  const add = await gateway
    .setGroupMembers("g1", { operation: "ADD", members: [E(2)] })
    .catch((e: unknown) => e);
  expect(add).toBeInstanceOf(VerificationFailedError);
  expect((add as VerificationFailedError).observed).toMatch(/missing members/);
  const remove = await gateway
    .setGroupMembers("g1", { operation: "REMOVE", members: [E(1)] })
    .catch((e: unknown) => e);
  expect((remove as VerificationFailedError).observed).toMatch(/still members/);
});

test("a member change that took effect passes both reads, and REPLACE compares as a set", async () => {
  const fake = createFakeGateway({ listGroups: () => [grp([E(2), E(1)])] });
  const gateway = withVerifyAfterDelete(fake, { delayMs: 0 });
  await gateway.setGroupMembers("g1", { operation: "REPLACE", members: [E(1), E(2)] });
  await expect(
    gateway.setGroupMembers("g1", { operation: "REPLACE", members: [E(1)] }),
  ).rejects.toThrow(/unexpected members/);
});

const draft = (id?: string) => ({
  ...(id ? { id } : {}),
  routine: { name: "Say hi", status: "DISABLED" },
});
const listed = (id: string, name: string, status: string) => ({ id, name, status, raw: {} });

test("a saved routine is checked by id, name and status through a re-list", async () => {
  const created = { applied: true, result: { automationId: "r9" } };
  const ok = createFakeGateway({
    saveRoutine: () => created,
    listRoutines: () => [listed("r9", "Say hi", "DISABLED")],
  });
  await withVerifyAfterDelete(ok, { delayMs: 0 }).saveRoutine(draft() as never);
  expect(ok.calls.map(([op]) => op)).toEqual(["saveRoutine", "listRoutines", "listRoutines"]);

  const missing = createFakeGateway({ saveRoutine: () => created, listRoutines: () => [] });
  await expect(
    withVerifyAfterDelete(missing, { delayMs: 0 }).saveRoutine(draft() as never),
  ).rejects.toThrow(/not in the routine list/);

  const edited = createFakeGateway({ listRoutines: () => [listed("r1", "Say hi", "ENABLED")] });
  await expect(
    withVerifyAfterDelete(edited, { delayMs: 0 }).saveRoutine(draft("r1") as never),
  ).rejects.toThrow(/status is ENABLED, wanted DISABLED/);
});

test("skipped (not applied) deletes are not verified", async () => {
  const fake = createFakeGateway({
    deleteGroup: () => ({ applied: false, reason: "dry_run", preview: [] }),
  });
  await withVerifyAfterDelete(fake, { delayMs: 0 }).deleteGroup("g1");
  expect(fake.calls.map(([op]) => op)).toEqual(["deleteGroup"]);
});

test("non-verified operations are untouched", async () => {
  const fake = createFakeGateway();
  await withVerifyAfterDelete(fake, { delayMs: 0 }).renameDevice("d", "n");
  expect(fake.calls.map(([op]) => op)).toEqual(["renameDevice"]);
});

test("forgetEndpoint verifies via listDevices and notifications via listAlarmsAndTimers", async () => {
  const fake = createFakeGateway();
  const gateway = withVerifyAfterDelete(fake, { delayMs: 0 });
  await gateway.forgetEndpoint("e1");
  await gateway.deleteNotification("n1");
  expect(fake.calls.map(([op]) => op)).toEqual([
    "forgetEndpoint",
    "listDevices",
    "listDevices",
    "deleteNotification",
    "listAlarmsAndTimers",
    "listAlarmsAndTimers",
  ]);
});
