import { afterEach, expect, jest, test } from "@jest/globals";
import { exitWhenFlushed, main } from "../main.js";

const savedConfigDir = process.env["ALEXACTL_CONFIG_DIR"];
const savedExitCode = process.exitCode;

afterEach(() => {
  jest.restoreAllMocks();
  if (savedConfigDir === undefined) delete process.env["ALEXACTL_CONFIG_DIR"];
  else process.env["ALEXACTL_CONFIG_DIR"] = savedConfigDir;
  process.exitCode = savedExitCode;
});

test("exitWhenFlushed exits explicitly with the process exit code after the streams flushed", async () => {
  const events: string[] = [];
  const stream = (name: string) => ({
    write: (_chunk: string, cb: () => void) => {
      events.push(`flush ${name}`);
      setImmediate(cb);
    },
  });
  await exitWhenFlushed({
    streams: [stream("stdout"), stream("stderr")],
    exitCode: () => 7,
    exit: (code) => void events.push(`exit ${code}`),
  });
  expect(events).toEqual(["flush stdout", "flush stderr", "exit 7"]);
});

test("exitWhenFlushed defaults to exit code 0", async () => {
  const codes: number[] = [];
  await exitWhenFlushed({
    streams: [],
    exitCode: () => undefined,
    exit: (code) => void codes.push(code),
  });
  expect(codes).toEqual([0]);
});

test("a relative ALEXACTL_CONFIG_DIR is reported as a ConfigError with exit code 7 by commands that need the paths", async () => {
  process.env["ALEXACTL_CONFIG_DIR"] = "rel/dir";
  const lines: string[] = [];
  jest.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  });
  await main(["node", "alexactl", "inventory"]);
  expect(lines.join("")).toContain(
    'alexactl: ALEXACTL_CONFIG_DIR must be an absolute path, got "rel/dir".',
  );
  expect(process.exitCode).toBe(7);
});

test("top-level error output is redacted", async () => {
  const lines: string[] = [];
  jest.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  });
  process.env["ALEXACTL_CONFIG_DIR"] = "Atna|TOKEN-SECRET";
  await main(["node", "alexactl", "inventory"]);
  const out = lines.join("");
  expect(out).toContain("alexactl:");
  expect(out).not.toContain("TOKEN-SECRET");
});

test("doctor shows a failed config dir line for a relative ALEXACTL_CONFIG_DIR", async () => {
  process.env["ALEXACTL_CONFIG_DIR"] = "rel/dir";
  const out: string[] = [];
  const err: string[] = [];
  jest.spyOn(process.stdout, "write").mockImplementation((chunk: string | Uint8Array) => {
    out.push(String(chunk));
    return true;
  });
  jest.spyOn(process.stderr, "write").mockImplementation((chunk: string | Uint8Array) => {
    err.push(String(chunk));
    return true;
  });
  await main(["node", "alexactl", "doctor"]);
  expect(err.join("")).toBe("");
  expect(out.join("")).toMatch(/\[fail\] config dir: ALEXACTL_CONFIG_DIR must be an absolute path/);
  expect(process.exitCode).toBe(1);
});
