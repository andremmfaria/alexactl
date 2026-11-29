import { expect, test } from "@jest/globals";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { appendPrivateLine, ensurePrivateDir, writePrivateFile } from "../privateFs.js";

const posixOnly = process.platform === "win32" ? test.skip : test;
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "alexactl-privatefs-"));

test("ensurePrivateDir creates missing parents and tolerates an existing directory", () => {
  const dir = path.join(tmp(), "a", "b");
  ensurePrivateDir(dir);
  expect(fs.statSync(dir).isDirectory()).toBe(true);
  expect(() => ensurePrivateDir(dir)).not.toThrow();
});

test("writePrivateFile writes the data and overwrites by default", () => {
  const file = path.join(tmp(), "f.json");
  writePrivateFile(file, "one");
  writePrivateFile(file, Buffer.from("two"));
  expect(fs.readFileSync(file, "utf8")).toBe("two");
});

test("writePrivateFile exclusive refuses an existing file and leaves it untouched", () => {
  const file = path.join(tmp(), "f.json");
  writePrivateFile(file, "one", { exclusive: true });
  expect(() => writePrivateFile(file, "two", { exclusive: true })).toThrow(/EEXIST/);
  expect(fs.readFileSync(file, "utf8")).toBe("one");
});

test("appendPrivateLine creates the parent directory and appends one line per call", () => {
  const file = path.join(tmp(), "sub", "audit.jsonl");
  appendPrivateLine(file, "first");
  appendPrivateLine(file, "second");
  expect(fs.readFileSync(file, "utf8")).toBe("first\nsecond\n");
});

posixOnly("modes are 0600 for files and 0700 for directories", () => {
  const root = tmp();
  const dir = path.join(root, "d");
  ensurePrivateDir(dir);
  const written = path.join(dir, "w");
  const appended = path.join(dir, "a");
  writePrivateFile(written, "x");
  appendPrivateLine(appended, "x");
  expect(fs.statSync(dir).mode & 0o777).toBe(0o700);
  expect(fs.statSync(written).mode & 0o777).toBe(0o600);
  expect(fs.statSync(appended).mode & 0o777).toBe(0o600);
});
