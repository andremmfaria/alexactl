import { readFileSync } from "node:fs";

// Unit tests read the same redacted recordings the e2e mock serves, so each real-account
// sample lives in one file: tests/support/fixtures/recorded (see the README there).
const dir = new URL("../../../../tests/support/fixtures/", import.meta.url);

export function readFixture(name: string): unknown {
  return JSON.parse(readFileSync(new URL(name, dir), "utf8")) as unknown;
}

interface EndpointsEnvelope {
  data: { endpoints: { items: unknown[] } };
}

export const endpointItems = (name: string): unknown[] =>
  (readFixture(name) as EndpointsEnvelope).data.endpoints.items;
