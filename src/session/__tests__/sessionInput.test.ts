import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { PassThrough } from "node:stream";
import { afterEach, beforeEach, expect, test } from "@jest/globals";
import { readSessionFile, readSessionJson, type SessionInput } from "../sessionInput.js";

function pipe(text: string): SessionInput {
  const stream = new PassThrough();
  stream.end(text);
  return stream as unknown as SessionInput;
}

function terminal() {
  const raw: boolean[] = [];
  const stream = new PassThrough();
  const input = Object.assign(stream, {
    isTTY: true,
    setRawMode: (mode: boolean) => void raw.push(mode),
  }) as unknown as SessionInput;
  return { input, stream, raw };
}

let dir: string;
beforeEach(() => void (dir = mkdtempSync(path.join(os.tmpdir(), "alexactl-input-"))));
afterEach(() => rmSync(dir, { recursive: true, force: true, maxRetries: 3 }));

test("piped input is read whole, so pretty printed JSON works", async () => {
  expect(await readSessionJson({ input: pipe('{\n  "a": 1\n}\n') })).toBe('{\n  "a": 1\n}');
});

test("empty input is a usage error", async () => {
  await expect(readSessionJson({ input: pipe("\n") })).rejects.toThrow(/No session JSON/);
});

test("an oversized input is refused", async () => {
  await expect(readSessionJson({ input: pipe("x".repeat(70_000)) })).rejects.toThrow(/too long/);
});

test("terminal input is read in raw mode, never echoed, and raw mode is restored", async () => {
  const { input, stream, raw } = terminal();
  const written: string[] = [];
  const pending = readSessionJson({ input, write: (t) => void written.push(t) });
  stream.write('{"a":\u007f"b"');
  stream.write("}\r");
  expect(await pending).toBe('{"a""b"}');
  expect(raw).toEqual([true, false]);
  expect(written.join("")).toContain("hidden");
  expect(written.join("")).not.toContain("b");
});

test("Ctrl+C at the prompt cancels", async () => {
  const { input, stream, raw } = terminal();
  const pending = readSessionJson({ input, write: () => undefined });
  stream.write("{\u0003");
  await expect(pending).rejects.toThrow(/Cancelled/);
  expect(raw).toEqual([true, false]);
});

test("a private file is read and trimmed", () => {
  const file = path.join(dir, "s.json");
  writeFileSync(file, '{"a":1}\n', { mode: 0o600 });
  chmodSync(file, 0o600);
  expect(readSessionFile(file)).toBe('{"a":1}');
});

test("a file readable by group or others is refused on POSIX without reading it", () => {
  const file = path.join(dir, "s.json");
  writeFileSync(file, "SECRET-CONTENT");
  chmodSync(file, 0o644);
  const run = () => readSessionFile(file, { platform: "linux" });
  expect(run).toThrow(/readable by other users .* chmod 600/);
  try {
    run();
  } catch (e) {
    expect((e as Error).message).not.toContain("SECRET");
  }
});

test("the permission check is skipped on win32", () => {
  const file = path.join(dir, "s.json");
  writeFileSync(file, "{}");
  chmodSync(file, 0o644);
  expect(readSessionFile(file, { platform: "win32" })).toBe("{}");
});

test("a missing file or a directory is a usage error", () => {
  expect(() => readSessionFile(path.join(dir, "nope"))).toThrow(/Cannot read the session file/);
  expect(() => readSessionFile(dir)).toThrow(/Cannot read|not a regular file/);
});
