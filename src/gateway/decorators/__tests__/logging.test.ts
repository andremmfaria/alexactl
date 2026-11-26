import { expect, test } from "@jest/globals";
import { Writable } from "node:stream";
import { createFakeGateway } from "../../../testing/fakeGateway.js";
import { createLogger } from "../../../utils/logging.js";
import { withLogging } from "../logging.js";

function captured() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _e, cb) {
      lines.push(chunk.toString());
      cb();
    },
  });
  return { lines, logger: createLogger({ level: "debug", stream }) };
}

test("logs operation name and outcome but not arguments", async () => {
  const { lines, logger } = captured();
  await withLogging(createFakeGateway(), logger).speak("S1", "private sentence", "speak");
  const out = lines.join("");
  expect(out).toContain("speak");
  expect(out).toContain('"applied":true');
  expect(out).not.toContain("private sentence");
});

test("logs failures and rethrows", async () => {
  const { lines, logger } = captured();
  const fake = createFakeGateway({
    listDevices: () => {
      throw new Error("kaput");
    },
  });
  await expect(withLogging(fake, logger).listDevices()).rejects.toThrow("kaput");
  expect(lines.join("")).toContain("kaput");
});
