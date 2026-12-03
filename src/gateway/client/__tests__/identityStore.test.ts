import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, test } from "@jest/globals";
import type { AttemptRecord } from "@andremmfaria/alexa-client/identity";
import { expectPrivateMode } from "../../../testing/fsAssert.js";
import {
  FileIdentityStore,
  identityFiles,
  summarizeVerdicts,
  type IdentityFiles,
} from "../identityStore.js";

const HOST = "alexa.amazon.co.uk";
const NOW = Date.parse("2026-12-03T12:00:00.000Z");
const DAY = 24 * 60 * 60 * 1000;

let root: string;
let configDir: string;
let files: IdentityFiles;
let store: FileIdentityStore;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-identity-"));
  // A directory that does not exist yet: the store must create it 0700.
  configDir = path.join(root, "cfg");
  files = identityFiles({ configDir });
  store = new FileIdentityStore({ configDir }, () => NOW);
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const attempt: AttemptRecord = {
  timestamp: "2026-12-03T12:00:00.000Z",
  operation: "listEndpoints",
  profile: "P1-ios-bridge",
  host: HOST,
  status: 403,
  contentTypeClass: "html",
  bodyClass: "html",
  httpsGetCount: 1,
};

function writeApprovals(value: unknown): void {
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(files.approvals, JSON.stringify(value));
}

test("file names live in the config directory", () => {
  expect(files).toEqual({
    halt: path.join(configDir, "live-halt"),
    approvals: path.join(configDir, "live-approvals.json"),
    attempts: path.join(configDir, "identity-attempts.jsonl"),
    verdicts: path.join(configDir, "identity-verdicts.json"),
    markers: path.join(configDir, "identity-markers.json"),
  });
});

test("appendAttempt creates a 0600 log in a 0700 directory and appends one line per attempt", async () => {
  await store.appendAttempt(attempt);
  await store.appendAttempt({ ...attempt, operation: "second" });
  expectPrivateMode(configDir, "dir");
  expectPrivateMode(files.attempts, "file");
  const lines = fs.readFileSync(files.attempts, "utf8").trim().split("\n");
  expect(lines).toHaveLength(2);
  expect(JSON.parse(lines[0])).toEqual(attempt);
});

test("the attempt log carries only the record shape", async () => {
  const extra = {
    ...attempt,
    cookie: "SECRET",
    userAgent: "SECRET-UA",
    body: "SECRET-BODY",
  } as AttemptRecord;
  await store.appendAttempt(extra);
  const text = fs.readFileSync(files.attempts, "utf8");
  expect(text).not.toContain("SECRET");
});

test("markers and verdicts are stored 0600 and read back", async () => {
  await store.setMarker(HOST, { lastRunAt: NOW, lockedUntil: NOW + DAY });
  await store.setMarker("other.host", { lastRunAt: 1 });
  await store.putVerdict({ host: HOST, family: "smarthome", profile: "P1-ios-bridge", at: NOW });
  await store.putVerdict({ host: HOST, family: "smarthome", profile: "P2-ios-webview", at: NOW });
  expectPrivateMode(files.markers, "file");
  expectPrivateMode(files.verdicts, "file");
  expect(await store.getMarker(HOST)).toEqual({ lastRunAt: NOW, lockedUntil: NOW + DAY });
  expect(await store.getMarker("other.host")).toEqual({ lastRunAt: 1 });
  expect(await store.getMarker("unknown")).toBeUndefined();
  // A second verdict for the same host and family replaces the first.
  expect((await store.getVerdict(HOST, "smarthome"))?.profile).toBe("P2-ios-webview");
  expect(await store.getVerdict(HOST, "routines")).toBeUndefined();
});

test("a rewrite keeps the file private", async () => {
  await store.setMarker(HOST, { lastRunAt: 1 });
  await store.setMarker(HOST, { lastRunAt: 2 });
  expectPrivateMode(files.markers, "file");
  expect((await store.getMarker(HOST))?.lastRunAt).toBe(2);
});

test("a corrupt marker file is an error, not an empty marker", async () => {
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(files.markers, "{not json");
  await expect(store.getMarker(HOST)).rejects.toThrow();
});

test("isHalted follows the live-halt marker", async () => {
  expect(await store.isHalted()).toBe(false);
  fs.mkdirSync(configDir, { recursive: true });
  fs.writeFileSync(files.halt, "");
  expect(await store.isHalted()).toBe(true);
});

test("ladderAcknowledged: absent, fresh, stale, future dated and corrupt approvals", async () => {
  expect(await store.ladderAcknowledged()).toBe(false);
  writeApprovals({ ogLadder: { recordedAt: new Date(NOW - 29 * DAY).toISOString() } });
  expect(await store.ladderAcknowledged()).toBe(true);
  writeApprovals({ ogLadder: { recordedAt: new Date(NOW - 31 * DAY).toISOString() } });
  expect(await store.ladderAcknowledged()).toBe(false);
  writeApprovals({ ogLadder: { recordedAt: new Date(NOW + DAY).toISOString() } });
  expect(await store.ladderAcknowledged()).toBe(false);
  writeApprovals({ ogLadder: { recordedAt: "yesterday" } });
  expect(await store.ladderAcknowledged()).toBe(false);
  fs.writeFileSync(files.approvals, "{broken");
  expect(await store.ladderAcknowledged()).toBe(false);
});

test("lastRunConfirmed needs a confirmation at or after the last run", async () => {
  // No previous run on this host: nothing to confirm.
  expect(await store.lastRunConfirmed(HOST)).toBe(true);
  await store.setMarker(HOST, { lastRunAt: NOW - 2 * DAY });
  expect(await store.lastRunConfirmed(HOST)).toBe(false);
  writeApprovals({ ladderRunConfirmed: { [HOST]: new Date(NOW - 3 * DAY).toISOString() } });
  expect(await store.lastRunConfirmed(HOST)).toBe(false);
  writeApprovals({ ladderRunConfirmed: { [HOST]: new Date(NOW - DAY).toISOString() } });
  expect(await store.lastRunConfirmed(HOST)).toBe(true);
});

test("verdictAccepted reads host/family entries", async () => {
  expect(await store.verdictAccepted(HOST, "smarthome")).toBe(false);
  writeApprovals({ verdictAccepted: [`${HOST}/smarthome`] });
  expect(await store.verdictAccepted(HOST, "smarthome")).toBe(true);
  expect(await store.verdictAccepted(HOST, "routines")).toBe(false);
  writeApprovals({ verdictAccepted: "alexa.amazon.co.uk/smarthome" });
  expect(await store.verdictAccepted(HOST, "smarthome")).toBe(false);
});

test("summarizeVerdicts: a missing file is none recorded, a corrupt one throws", async () => {
  expect(summarizeVerdicts({ configDir })).toBe("none recorded");
  await store.putVerdict({ host: HOST, family: "smarthome", profile: "P1-ios-bridge", at: NOW });
  expect(summarizeVerdicts({ configDir })).toBe(`${HOST} smarthome: P1-ios-bridge`);
  fs.writeFileSync(files.verdicts, "{nope");
  expect(() => summarizeVerdicts({ configDir })).toThrow();
});
