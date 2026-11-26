import { expect, test } from "@jest/globals";
import { createFakeGateway } from "../../testing/fakeGateway.js";
import { OPERATIONS } from "../../utils/types.js";
import { intercept } from "../intercept.js";

test("intercepts every registered operation exactly once", async () => {
  const seen: string[] = [];
  const gateway = intercept(createFakeGateway(), async (op, _args, next) => {
    seen.push(op);
    return next();
  });
  for (const op of Object.keys(OPERATIONS)) {
    await (gateway as unknown as Record<string, () => Promise<unknown>>)[op]!();
  }
  expect(seen).toEqual(Object.keys(OPERATIONS));
});

test("passes arguments through and lets the interceptor replace the result", async () => {
  const fake = createFakeGateway();
  const gateway = intercept(fake, async (op, args) => ({ op, args }));
  await expect(gateway.renameDevice("d1", "new")).resolves.toEqual({
    op: "renameDevice",
    args: ["d1", "new"],
  });
  expect(fake.calls).toEqual([]);
});
