import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "@jest/globals";
import { LIB_ERROR_KINDS, classifyResponse, type OperationRef } from "../src/index.js";

const PKG = resolve(dirname(fileURLToPath(import.meta.url)), "..");

interface Row {
  name: string;
  input: { status?: number; contentType?: string; body?: unknown; message?: string };
  expected: { kind: string | null; status?: number };
}

const table = JSON.parse(readFileSync(resolve(PKG, "spec/golden/classify.json"), "utf8")) as {
  rows: Row[];
};
const op: OperationRef = { protocol: "rest", id: "testOp", write: false };

describe("classifyResponse golden table", () => {
  test("has rows and unique names", () => {
    expect(table.rows.length).toBeGreaterThan(20);
    expect(new Set(table.rows.map((r) => r.name)).size).toBe(table.rows.length);
  });

  test("every expected kind is a closed LibError kind or null", () => {
    for (const row of table.rows) {
      if (row.expected.kind !== null) expect(LIB_ERROR_KINDS).toContain(row.expected.kind);
    }
  });

  test.each(table.rows.map((r) => [r.name, r] as const))("%s", (_name, row) => {
    const got = classifyResponse(row.input, op);
    if (row.expected.kind === null) {
      expect(got).toBeNull();
      return;
    }
    expect(got?.kind).toBe(row.expected.kind);
    expect(got?.status).toBe(row.expected.status);
    expect(got?.operation).toBe("testOp");
  });

  test("never copies body or message text into the error", () => {
    const got = classifyResponse(
      { status: 500, body: "SECRET-COOKIE-VALUE", message: "SECRET-MSG" },
      op,
    );
    expect(JSON.stringify(got)).not.toMatch(/SECRET/);
  });
});
