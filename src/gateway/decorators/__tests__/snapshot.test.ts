import { expect, test } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { UsageError } from "../../../utils/errors.js";
import type { Device } from "../../../utils/types.js";
import { withDryRunGuard } from "../dryRunGuard.js";
import { withSnapshot } from "../snapshot.js";

const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-snap-")), "snapshots");

const lamp: Device = {
  kind: "smarthome",
  id: "amzn1.alexa.endpoint.1",
  name: "Lamp",
  type: "LIGHT",
  reachability: "unknown",
  room: null,
  smarthome: {
    endpointId: "amzn1.alexa.endpoint.1",
    applianceId: "SKILL_x",
    manufacturerName: "Acme",
    connectedVia: undefined,
    enablement: "ENABLED",
    modelName: undefined,
    dmsBacked: false,
  },
};
const groups = [
  { id: "g1", name: "Office", memberIds: ["amzn1.alexa.endpoint.1", "x"], source: "graphql" },
  { id: "g2", name: "Other", memberIds: ["y"], source: "graphql" },
];

test("forgetEndpoint snapshots the device and the groups it belongs to before deleting", async () => {
  const dir = tmp();
  const seen: string[] = [];
  const fake = createFakeGateway({ listDevices: () => [lamp], listGroups: () => groups });
  const gateway = withSnapshot(fake, { dir, onSnapshot: (f) => void seen.push(f) });
  await gateway.forgetEndpoint("amzn1.alexa.endpoint.1");

  expect(fake.calls.map(([op]) => op)).toEqual(["listDevices", "listGroups", "forgetEndpoint"]);
  expect(seen).toHaveLength(1);
  expect(fs.statSync(seen[0]!).mode & 0o777).toBe(0o600);
  expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
  const doc = JSON.parse(fs.readFileSync(seen[0]!, "utf8"));
  expect(doc).toMatchObject({
    format: "alexactl-snapshot",
    version: 1,
    operation: "forgetEndpoint",
    target: { id: "amzn1.alexa.endpoint.1", name: "Lamp" },
  });
  expect(doc.groups.map((g: { id: string }) => g.id)).toEqual(["g1"]);
});

test("an applianceId is not accepted as the target and nothing is deleted", async () => {
  const fake = createFakeGateway({ listDevices: () => [lamp], listGroups: () => [] });
  const seen: string[] = [];
  const gateway = withSnapshot(fake, { dir: tmp(), onSnapshot: (f) => void seen.push(f) });
  await expect(gateway.forgetEndpoint("SKILL_x")).rejects.toThrow(/applianceId/);
  expect(seen).toEqual([]);
  expect(fake.calls.map(([op]) => op)).toEqual(["listDevices"]);
});

test("the group snapshot also catches groups that reference the applianceId", async () => {
  const fake = createFakeGateway({
    listDevices: () => [lamp],
    listGroups: () => [{ id: "g9", name: "Old", memberIds: ["SKILL_x"], source: "phoenix-legacy" }],
  });
  const seen: string[] = [];
  await withSnapshot(fake, { dir: tmp(), onSnapshot: (f) => void seen.push(f) }).forgetEndpoint(
    "amzn1.alexa.endpoint.1",
  );
  expect(JSON.parse(fs.readFileSync(seen[0]!, "utf8")).groups).toHaveLength(1);
});

test("setGroupMembers is snapshotted before the change and an unknown group aborts it", async () => {
  const seen: string[] = [];
  const fake = createFakeGateway({ listGroups: () => groups });
  const gateway = withSnapshot(fake, { dir: tmp(), onSnapshot: (f) => void seen.push(f) });
  await gateway.setGroupMembers("g1", { operation: "ADD", members: ["x"] });
  expect(fake.calls.map(([op]) => op)).toEqual(["listGroups", "setGroupMembers"]);
  const doc = JSON.parse(fs.readFileSync(seen[0]!, "utf8"));
  expect(doc).toMatchObject({ operation: "setGroupMembers", target: { id: "g1" } });
  expect(doc.args[1]).toEqual({ operation: "ADD", members: ["x"] });
  await expect(
    gateway.setGroupMembers("nope", { operation: "ADD", members: ["x"] }),
  ).rejects.toBeInstanceOf(UsageError);
  expect(fake.calls.filter(([op]) => op === "setGroupMembers")).toHaveLength(1);
});

test("deleteRoutine snapshots the full routine definition", async () => {
  const seen: string[] = [];
  const routine = {
    id: "r1",
    name: "Morning",
    status: "ENABLED",
    raw: { automationId: "r1", a: 1 },
  };
  const fake = createFakeGateway({ getRoutine: () => routine });
  await withSnapshot(fake, { dir: tmp(), onSnapshot: (f) => void seen.push(f) }).deleteRoutine(
    "r1",
  );
  expect(JSON.parse(fs.readFileSync(seen[0]!, "utf8")).target.raw).toEqual({
    automationId: "r1",
    a: 1,
  });
});

test("deleteGroup and deleteNotification snapshot their target", async () => {
  const seen: string[] = [];
  const fake = createFakeGateway({
    listGroups: () => groups,
    listAlarmsAndTimers: () => [{ id: "n1", type: "Alarm", label: "x", raw: {} }],
  });
  const gateway = withSnapshot(fake, { dir: tmp(), onSnapshot: (f) => void seen.push(f) });
  await gateway.deleteGroup("g2");
  await gateway.deleteNotification("n1");
  expect(seen).toHaveLength(2);
  expect(fake.calls.map(([op]) => op)).toEqual([
    "listGroups",
    "deleteGroup",
    "listAlarmsAndTimers",
    "deleteNotification",
  ]);
});

test("no snapshot, no delete: a missing target aborts before the destructive call", async () => {
  const fake = createFakeGateway({ listDevices: () => [], listGroups: () => [] });
  const gateway = withSnapshot(fake, { dir: tmp() });
  await expect(gateway.forgetEndpoint("nope")).rejects.toBeInstanceOf(UsageError);
  await expect(gateway.deleteGroup("nope")).rejects.toBeInstanceOf(UsageError);
  expect(fake.calls.map(([op]) => op)).not.toContain("forgetEndpoint");
  expect(fake.calls.map(([op]) => op)).not.toContain("deleteGroup");
});

test("no snapshot, no delete: an unwritable snapshot dir aborts the delete", async () => {
  const blocker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-snap-")), "file");
  fs.writeFileSync(blocker, "x");
  const fake = createFakeGateway({ listGroups: () => groups });
  const gateway = withSnapshot(fake, { dir: path.join(blocker, "snapshots") });
  await expect(gateway.deleteGroup("g1")).rejects.toThrow(/nothing deleted/);
  expect(fake.calls.map(([op]) => op)).toEqual(["listGroups"]);
});

test("reads and non-destructive writes never snapshot", async () => {
  const dir = tmp();
  const fake = createFakeGateway();
  const gateway = withSnapshot(fake, { dir });
  await gateway.listDevices();
  await gateway.renameDevice("d", "n");
  expect(fs.existsSync(dir)).toBe(false);
});

test("under the dry-run guard a skipped delete writes no snapshot", async () => {
  const dir = tmp();
  const fake = createFakeGateway({ listGroups: () => groups });
  const gateway = withDryRunGuard(withSnapshot(fake, { dir }), {});
  const outcome = await gateway.deleteGroup("g1");
  expect(outcome.applied).toBe(false);
  expect(fs.existsSync(dir)).toBe(false);
  expect(fake.calls).toEqual([]);
});
