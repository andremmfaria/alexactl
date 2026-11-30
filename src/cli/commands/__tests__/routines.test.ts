import { expect, test } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { expectPrivateMode } from "../../../testing/fsAssert.js";
import { UsageError } from "../../../utils/errors.js";
import {
  lockRoutineFixture,
  unsupportedNodeRoutineFixture,
  singleActionRoutineFixture,
} from "../../../gateway/wire/__fixtures__/routineDetail.js";
import { createRenderer } from "../../render.js";
import * as routines from "../routines.js";

const routine = (id: string, name: string, raw: unknown = { automationId: id, name }) => ({
  id,
  name,
  status: "ENABLED",
  raw,
});

function ctx(overrides = {}) {
  const gateway = createFakeGateway(overrides);
  return {
    gateway,
    ctx: { gateway, render: createRenderer({ json: true, write: () => undefined }) },
  };
}
const tmp = (name: string) => path.join(os.tmpdir(), `alexactl-${name}-${process.pid}.json`);

async function exported(raws: unknown[], file: string) {
  const { ctx: c } = ctx({
    listRoutines: () => raws.map((r, i) => routine(`r${i}`, (r as { name: string }).name, r)),
  });
  await routines.exportRoutines(c, file, { yes: true });
}

test("listRoutines normalizes the gateway routines", async () => {
  const { ctx: c } = ctx({ listRoutines: () => [routine("r1", "Good Morning")] });
  expect(await routines.listRoutines(c)).toEqual([
    { id: "r1", name: "Good Morning", status: "ENABLED" },
  ]);
});

test("exportRoutines writes the alexactl format only with --yes, importable, mode 0600", async () => {
  const file = tmp("export");
  const raws = [singleActionRoutineFixture, unsupportedNodeRoutineFixture];
  const { ctx: c } = ctx({
    listRoutines: () => raws.map((r, i) => routine(`r${i}`, (r as { name: string }).name, r)),
  });
  expect((await routines.exportRoutines(c, file, {})).applied).toBe(false);
  expect(fs.existsSync(file)).toBe(false);
  expect((await routines.exportRoutines(c, file, { yes: true })).applied).toBe(true);
  const doc = JSON.parse(fs.readFileSync(file, "utf8"));
  expect(doc).toMatchObject({ format: "alexactl-routines-export", version: 2, importable: true });
  expect(doc.routines[0]).toMatchObject({ convertible: true, routine: { name: "Say hi" } });
  expect(doc.routines[1]).toMatchObject({ convertible: false });
  expectPrivateMode(file, "file");
  fs.unlinkSync(file);
});

test("import creates the routine DISABLED through saveRoutine", async () => {
  const file = tmp("import");
  await exported([singleActionRoutineFixture], file);
  const { ctx: c, gateway } = ctx();
  await routines.importRoutine(c, file);
  fs.unlinkSync(file);
  const draft = gateway.calls.at(-1)![1][0] as {
    id?: string;
    routine: { name: string; status: string };
  };
  expect(gateway.calls.at(-1)![0]).toBe("saveRoutine");
  expect(draft.id).toBeUndefined();
  expect(draft.routine).toMatchObject({ name: "Say hi", status: "DISABLED" });
});

test("import refuses a duplicate name, a non convertible routine, raw Amazon JSON and ambiguity", async () => {
  const file = tmp("refuse");
  await exported([singleActionRoutineFixture, unsupportedNodeRoutineFixture], file);
  const { ctx: c, gateway } = ctx({ listRoutines: () => [routine("x", "Say hi")] });
  await expect(routines.importRoutine(c, file, { routine: "Say hi" })).rejects.toThrow(
    /already exists/,
  );
  await expect(routines.importRoutine(c, file, { routine: "Branching thing" })).rejects.toThrow(
    /cannot be imported/,
  );
  await expect(routines.importRoutine(c, file)).rejects.toThrow(/choose one with --routine/);
  await routines.importRoutine(c, file, { routine: "Say hi", allowDuplicate: true });
  fs.writeFileSync(file, JSON.stringify(singleActionRoutineFixture));
  await expect(routines.importRoutine(c, file)).rejects.toBeInstanceOf(UsageError);
  fs.unlinkSync(file);
  expect(gateway.calls.filter(([op]) => op === "saveRoutine")).toHaveLength(1);
});

test("a routine acting on a lock is refused without --allow-sensitive, for import and edit", async () => {
  const file = tmp("lock");
  await exported([lockRoutineFixture], file);
  const { ctx: c, gateway } = ctx();
  await expect(routines.importRoutine(c, file)).rejects.toThrow(/--allow-sensitive/);
  await expect(routines.editRoutine(c, "r1", file)).rejects.toThrow(/--allow-sensitive/);
  expect(gateway.calls.map(([op]) => op)).not.toContain("saveRoutine");
  await routines.importRoutine(c, file, { allowSensitive: true });
  expect(gateway.calls.map(([op]) => op)).toContain("saveRoutine");
  fs.unlinkSync(file);
});

test("editRoutine checks the target exists then saves with its id", async () => {
  const file = tmp("edit");
  await exported([singleActionRoutineFixture], file);
  const { ctx: c, gateway } = ctx();
  await routines.editRoutine(c, "r9", file);
  fs.unlinkSync(file);
  expect(gateway.calls.map(([op]) => op)).toEqual(["getRoutine", "saveRoutine"]);
  expect((gateway.calls[1]![1][0] as { id: string }).id).toBe("r9");
});

test("triggerRoutine finds the routine by name and triggers it by id on the device", async () => {
  const { ctx: c, gateway } = ctx({ listRoutines: () => [routine("r1", "Good Morning")] });
  const result = await routines.triggerRoutine(c, "Good Morning", "S1");
  expect(result.applied).toBe(true);
  expect(gateway.calls.at(-1)).toEqual(["triggerRoutine", ["r1", "S1"]]);
});

test("triggerRoutine throws a UsageError when no routine matches", async () => {
  const { ctx: c } = ctx();
  const err = await routines.triggerRoutine(c, "Nope", "S1").catch((e: unknown) => e);
  expect(err).toBeInstanceOf(UsageError);
});

test("deleteRoutine goes through the gateway destructive operation", async () => {
  const { ctx: c, gateway } = ctx();
  await routines.deleteRoutine(c, "r1");
  expect(gateway.calls[0]).toEqual(["deleteRoutine", ["r1"]]);
});
