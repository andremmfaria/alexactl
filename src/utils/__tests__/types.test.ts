import { expect, test } from "@jest/globals";
import { OPERATIONS, OpKind, SKIP_MESSAGES, SkipReason, VerifyKind } from "../types.js";

test("every destructive operation declares a verifier", () => {
  for (const [name, meta] of Object.entries(OPERATIONS) as Array<
    [string, { kind: OpKind; verify?: VerifyKind }]
  >) {
    if (meta.kind === OpKind.Destructive)
      expect([name, meta.verify]).toEqual([name, expect.any(String)]);
  }
});

test("skip reasons keep the pre-rewrite messages", () => {
  expect(SKIP_MESSAGES[SkipReason.DryRun]).toBe("Dry run (pass --yes to apply).");
  expect(SKIP_MESSAGES[SkipReason.DestructiveNeedsYes]).toBe(
    "Destructive operation requires --yes.",
  );
});
