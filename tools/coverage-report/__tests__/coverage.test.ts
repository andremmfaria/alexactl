import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "@jest/globals";
import { parseValidators, render, run } from "../generate.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

describe("coverage report", () => {
  test("parseValidators separates the permissive unknown from modeled schemas", () => {
    const text = [
      'import { z } from "zod";',
      "",
      "export const AResponseSchema = z.unknown().optional();",
      "export const BResponseSchema = z",
      "  .looseObject({ a: z.unknown().optional() })",
      "  .optional();",
      "",
    ].join("\n");
    expect(parseValidators(text)).toEqual({ AResponseSchema: true, BResponseSchema: false });
  });

  test("render counts labels and families without listing names", () => {
    const label = (l: string) => ({ label: l });
    const text = render({
      graphql: [
        {
          id: "Q",
          family: "f",
          labels: {
            existence: label("CONFIRMED-static"),
            request: label("INFERRED"),
            response: label("UNKNOWN"),
            semantics: label("UNKNOWN"),
          },
        },
      ],
      rest: [{ id: "R", family: "g", status: "CONFIRMED-static", tier: "catalog" }],
      callsiteCounts: { rows: 2 },
      validators: { QResultSchema: false, RResponseSchema: true },
    });
    expect(text).toContain("Operations in the spec: 2 (REST 1, GraphQL 1)");
    expect(text).toMatch(/\| GraphQL\s+\| f\s+\| 1\s+\| 1\s+\| 0\s+\|/);
    expect(text).toMatch(/\| REST\s+\| g\s+\| 1\s+\| 0\s+\| 1\s+\|/);
    expect(text).not.toMatch(/\bQ\b.*\bR\b/);
  });

  test("the committed report is up to date", () => {
    expect(run(ROOT, true).ok).toBe(true);
  });
});
