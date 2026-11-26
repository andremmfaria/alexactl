import { OPERATIONS, type AlexaGateway, type OperationName } from "../utils/types.js";

export type Interceptor = (
  op: OperationName,
  args: unknown[],
  next: () => Promise<unknown>,
) => Promise<unknown>;

const OPERATION_NAMES = new Set<string>(Object.keys(OPERATIONS));

// Wraps every gateway operation (the keys of OPERATIONS) with one interceptor. The compile-time
// `satisfies Record<keyof AlexaGateway>` on OPERATIONS keeps this list complete.
export function intercept(inner: AlexaGateway, interceptor: Interceptor): AlexaGateway {
  return new Proxy(inner, {
    get(target, prop, receiver) {
      if (typeof prop === "string" && OPERATION_NAMES.has(prop)) {
        const op = prop as OperationName;
        return (...args: unknown[]) =>
          interceptor(op, args, () =>
            (target[op] as (...a: unknown[]) => Promise<unknown>)(...args),
          );
      }
      return Reflect.get(target, prop, receiver) as unknown;
    },
  });
}
