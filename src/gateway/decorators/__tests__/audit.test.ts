import { expect, test } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { expectPrivateMode } from "../../../testing/fsAssert.js";
import { AlexaError, UsageError, VerificationFailedError } from "../../../utils/errors.js";
import { withAuditLog } from "../audit.js";

const fresh = () =>
  path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-audit-")), "sub", "audit.jsonl");
const lines = (file: string) =>
  fs
    .readFileSync(file, "utf8")
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
const now = () => new Date("2026-11-29T10:00:00.000Z");

test("an applied write is appended with ids only, file 0600 and directory 0700", async () => {
  const file = fresh();
  const fake = createFakeGateway();
  const gateway = withAuditLog(fake, { file, now });
  await gateway.deleteGroup("g1");
  await gateway.setGroupMembers("g1", { operation: "ADD", members: ["e1"] });
  await gateway.speak("S1", "private words", "speak");
  const entries = lines(file);
  expect(entries[0]).toEqual({
    format: "alexactl-audit",
    at: now().toISOString(),
    operation: "deleteGroup",
    target: "g1",
    outcome: "applied",
  });
  expect(entries[1]).toMatchObject({
    operation: "setGroupMembers",
    target: "g1",
    change: "ADD",
    members: ["e1"],
    outcome: "applied",
  });
  expectPrivateMode(file, "file");
  expectPrivateMode(path.dirname(file), "dir");
  expect(fs.readFileSync(file, "utf8")).not.toContain("private words");
});

test("it appends, never rewrites", async () => {
  const file = fresh();
  const gateway = withAuditLog(createFakeGateway(), { file, now });
  await gateway.deleteGroup("g1");
  await gateway.deleteGroup("g2");
  expect(lines(file).map((e) => e["target"])).toEqual(["g1", "g2"]);
});

test("reads, skipped writes and usage refusals are not logged", async () => {
  const file = fresh();
  const fake = createFakeGateway({
    deleteGroup: () => ({ applied: false, reason: "dry_run", preview: [] }),
    deleteRoutine: () => {
      throw new UsageError("no such routine");
    },
  });
  const gateway = withAuditLog(fake, { file, now });
  await gateway.listDevices();
  await gateway.deleteGroup("g1");
  await expect(gateway.deleteRoutine("r1")).rejects.toBeInstanceOf(UsageError);
  expect(fs.existsSync(file)).toBe(false);
});

test("a verification failure and an unknown outcome are logged and still thrown", async () => {
  const file = fresh();
  const fake = createFakeGateway({
    deleteGroup: () => {
      throw new VerificationFailedError("deleteGroup", "g1 absent", "still present: g1");
    },
    forgetEndpoint: () => {
      throw new AlexaError("boom");
    },
  });
  const gateway = withAuditLog(fake, { file, now });
  await expect(gateway.deleteGroup("g1")).rejects.toBeInstanceOf(VerificationFailedError);
  await expect(gateway.forgetEndpoint("e1")).rejects.toBeInstanceOf(AlexaError);
  expect(lines(file).map((e) => e["outcome"])).toEqual(["verification_failed", "error"]);
});

test("a failing audit write is reported but does not undo or hide the applied change", async () => {
  const blocker = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-audit-")), "f");
  fs.writeFileSync(blocker, "x");
  const errors: string[] = [];
  const gateway = withAuditLog(createFakeGateway(), {
    file: path.join(blocker, "a.jsonl"),
    onError: (m) => void errors.push(m),
  });
  await expect(gateway.deleteGroup("g1")).resolves.toMatchObject({ applied: true });
  expect(errors[0]).toMatch(/could not append to the audit log/);
});
