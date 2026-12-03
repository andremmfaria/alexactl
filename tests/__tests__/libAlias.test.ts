import { expect, test } from "@jest/globals";
import { SPEC_VERSION as fromBarrel } from "@andremmfaria/alexa-client";
import { SPEC_VERSION as fromSpec } from "@andremmfaria/alexa-client/spec";

test("jest maps the library package and its spec subpath to the source", () => {
  expect(fromBarrel).toBe("0.0.0");
  expect(fromSpec).toBe(fromBarrel);
});
