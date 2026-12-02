import { expect, test } from "@jest/globals";
import { SPEC_VERSION } from "../src/index.js";

test("lib sources resolve .js specifiers to .ts through the jest mapper", () => {
  expect(SPEC_VERSION).toBe("0.0.0");
});
