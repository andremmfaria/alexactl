import { OPERATIONS, OpKind, type AlexaGateway, type OperationName } from "../utils/types.js";

export type FakeGateway = AlexaGateway & { calls: Array<[OperationName, unknown[]]> };

// Test double: every operation records its call and returns an empty list (reads) or an applied
// outcome (writes). Override individual operations as needed.
export function createFakeGateway(
  overrides: Partial<Record<OperationName, unknown>> = {},
): FakeGateway {
  const calls: Array<[OperationName, unknown[]]> = [];
  const fake: Record<string, unknown> = { calls };
  for (const op of Object.keys(OPERATIONS) as OperationName[]) {
    const impl = overrides[op] as ((...a: unknown[]) => unknown) | undefined;
    fake[op] = async (...args: unknown[]) => {
      calls.push([op, args]);
      if (impl) return impl(...args);
      return OPERATIONS[op].kind === OpKind.Read ? [] : { applied: true, result: undefined };
    };
  }
  return fake as unknown as FakeGateway;
}
