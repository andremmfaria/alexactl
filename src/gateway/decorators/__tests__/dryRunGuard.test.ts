import { expect, jest, test } from "@jest/globals";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { OpKind, SkipReason, type Planner } from "../../../utils/types.js";
import { decideWrite, withDryRunGuard } from "../dryRunGuard.js";

test("non-destructive write defaults to dry-run without --yes", () => {
  expect(decideWrite({}, OpKind.Write)).toEqual({ proceed: false, reason: SkipReason.DryRun });
});

test("non-destructive write proceeds with --yes", () => {
  expect(decideWrite({ yes: true }, OpKind.Write)).toEqual({ proceed: true });
});

test("destructive write refuses without --yes even if --dry-run=false", () => {
  expect(decideWrite({ dryRun: false }, OpKind.Destructive)).toEqual({
    proceed: false,
    reason: SkipReason.DestructiveNeedsYes,
  });
});

test("destructive write needs --yes AND --confirm with the exact target id", () => {
  expect(decideWrite({ yes: true }, OpKind.Destructive, "g1")).toEqual({
    proceed: false,
    reason: SkipReason.DestructiveNeedsConfirm,
  });
  expect(decideWrite({ yes: true, confirm: "other" }, OpKind.Destructive, "g1").proceed).toBe(
    false,
  );
  expect(decideWrite({ yes: true, confirm: "g1" }, OpKind.Destructive).proceed).toBe(false);
  expect(decideWrite({ confirm: "g1" }, OpKind.Destructive, "g1").proceed).toBe(false);
  expect(decideWrite({ yes: true, confirm: "g1" }, OpKind.Destructive, "g1")).toEqual({
    proceed: true,
  });
  // --dry-run still wins, and a non destructive write ignores --confirm
  expect(
    decideWrite({ yes: true, dryRun: true, confirm: "g1" }, OpKind.Destructive, "g1").proceed,
  ).toBe(false);
  expect(decideWrite({ yes: true }, OpKind.Write, "x")).toEqual({ proceed: true });
});

test("the guard passes the first argument as the confirm target and never calls the inner delete without it", async () => {
  const fake = createFakeGateway();
  const refused = await withDryRunGuard(fake, { yes: true }).deleteGroup("g1");
  expect(refused).toMatchObject({ applied: false, reason: SkipReason.DestructiveNeedsConfirm });
  await withDryRunGuard(fake, { yes: true, confirm: "g1" }).deleteGroup("g1");
  expect(fake.calls.map(([op]) => op)).toEqual(["deleteGroup"]);
});

test("explicit --dry-run keeps a write from proceeding, even with --yes", () => {
  expect(decideWrite({ dryRun: true }, OpKind.Write)).toEqual({
    proceed: false,
    reason: SkipReason.DryRun,
  });
  expect(decideWrite({ dryRun: true, yes: true }, OpKind.Write)).toEqual({
    proceed: false,
    reason: SkipReason.DryRun,
  });
});

test("dryRun:false without --yes is not consent for any non-read operation", () => {
  expect(decideWrite({ dryRun: false }, OpKind.Write)).toEqual({
    proceed: false,
    reason: SkipReason.DryRun,
  });
  expect(decideWrite({ dryRun: false, yes: false }, OpKind.Write)).toEqual({
    proceed: false,
    reason: SkipReason.DryRun,
  });
  expect(decideWrite({ dryRun: false, yes: false }, OpKind.Destructive).proceed).toBe(false);
  expect(decideWrite({ dryRun: false, yes: true }, OpKind.Write)).toEqual({ proceed: true });
});

test("guard never applies a write without --yes even with dryRun:false", async () => {
  const fake = createFakeGateway();
  const outcome = await withDryRunGuard(fake, { dryRun: false }).renameDevice("d", "n");
  expect(outcome.applied).toBe(false);
  expect(fake.calls).toEqual([]);
});

test("reads always proceed", () => {
  expect(decideWrite({}, OpKind.Read)).toEqual({ proceed: true });
});

test("guard returns a skipped outcome with a preview and never calls the inner write", async () => {
  const fake = createFakeGateway();
  const plan = jest.fn<Planner>(() => [{ method: "POST", path: "/p", experimental: true }]);
  const gateway = withDryRunGuard(fake, {}, plan);
  const outcome = await gateway.createGroup("Office", ["a1"]);
  expect(outcome).toEqual({
    applied: false,
    reason: SkipReason.DryRun,
    preview: [{ method: "POST", path: "/p", experimental: true }],
  });
  expect(plan).toHaveBeenCalledWith("createGroup", ["Office", ["a1"]]);
  expect(fake.calls).toEqual([]);
});

test("guard lets writes through with --yes and reads without flags", async () => {
  const fake = createFakeGateway();
  const gateway = withDryRunGuard(fake, { yes: true });
  await gateway.renameDevice("d1", "x");
  await withDryRunGuard(fake, {}).listDevices();
  expect(fake.calls.map(([op]) => op)).toEqual(["renameDevice", "listDevices"]);
});

test("destructive write is refused without --yes and never reaches the inner gateway", async () => {
  const fake = createFakeGateway();
  const outcome = await withDryRunGuard(fake, { dryRun: false }).deleteGroup("g1");
  expect(outcome.applied).toBe(false);
  expect(fake.calls).toEqual([]);
});
