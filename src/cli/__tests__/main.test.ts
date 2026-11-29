import { expect, test } from "@jest/globals";
import { exitWhenFlushed } from "../main.js";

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
