import { expect, test } from "@jest/globals";
import { SPEC_VERSION, graphqlValidators, restOperations } from "@andremmfaria/alexa-client";
import { librarySelfCheck } from "../index.js";

test("the self check reports the spec version and the operation count", () => {
  const info = librarySelfCheck();
  expect(info.specVersion).toBe(SPEC_VERSION);
  expect(info.restOperations).toBe(restOperations.length);
  expect(info.graphqlOperations).toBe(graphqlValidators.size);
  expect(info.operationCount).toBe(restOperations.length + graphqlValidators.size);
  expect(info.operationCount).toBeGreaterThan(0);
});

test("the barrel exposes the bridge, the store and the self check, and not the ladder", async () => {
  const barrel = await import("../index.js");
  expect(Object.keys(barrel).sort()).toEqual(
    [
      "FileIdentityStore",
      "RemoteLibTransport",
      "identityFiles",
      "librarySelfCheck",
      "mapClientError",
      "remoteCredentials",
      "summarizeVerdicts",
    ].sort(),
  );
});
