import type { ClassifyFn } from "./types.js";

// Minimal stand-in for D7 classifyResponse (T3.5 replaces it and the golden table). It only
// separates what the runtime needs to stay safe: HTTP failures, and a text body where JSON was
// expected. It never inspects headers or cookies.
export const defaultClassify: ClassifyFn = (res, op) => {
  const s = res.status;
  if (s === 401) return { kind: "auth", message: "unauthorized", operation: op.id, status: s };
  if (s === 429)
    return { kind: "rateLimited", message: "too many requests", operation: op.id, status: s };
  if (s !== undefined && s >= 400) {
    return { kind: "transport", message: `http ${String(s)}`, operation: op.id, status: s };
  }
  if (typeof res.body === "string") {
    return {
      kind: "shape",
      message: "body is not JSON",
      operation: op.id,
      ...(s !== undefined ? { status: s } : {}),
    };
  }
  return null;
};
