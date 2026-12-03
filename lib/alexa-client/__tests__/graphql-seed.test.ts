import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "@jest/globals";
import Ajv from "ajv";
import { Kind, parse } from "graphql";
import { load } from "js-yaml";
import { validateOperations } from "../src/spec/index.js";

const specDir = join(dirname(fileURLToPath(import.meta.url)), "..", "spec");
const opsDir = join(specDir, "graphql", "operations");
const files = readdirSync(opsDir)
  .filter((f) => f.endsWith(".graphql"))
  .sort();
const opsYaml = load(readFileSync(join(specDir, "operations.yaml"), "utf8")) as {
  operations: { id: string; kind: string; requiredPaths?: string[] }[];
};

describe("seeded GraphQL documents (T2.5)", () => {
  test("16 fenced documents plus the inline automations query", () => {
    expect(files).toHaveLength(17);
    expect(files).toContain("automations.graphql");
  });

  test.each(files)("%s parses, is balanced and has provenance", (file) => {
    const text = readFileSync(join(opsDir, file), "utf8");
    const doc = parse(text);
    expect(doc.definitions).toHaveLength(1);
    expect(text.split("{").length).toBe(text.split("}").length);
    expect(text).toMatch(/^# @provenance spec-6\.[1-6] (CONFIRMED-static|INFERRED)\n/);
    const def = doc.definitions[0];
    expect(def?.kind).toBe(Kind.OPERATION_DEFINITION);
    if (def?.kind === Kind.OPERATION_DEFINITION) {
      expect(`${def.name?.value}.graphql`).toBe(file);
    }
  });

  test("every document has a record with the same kind and empty required paths", () => {
    const byId = new Map(opsYaml.operations.map((o) => [o.id, o]));
    for (const file of files) {
      const def = parse(readFileSync(join(opsDir, file), "utf8")).definitions[0];
      if (def?.kind !== Kind.OPERATION_DEFINITION) throw new Error("not an operation");
      const rec = byId.get(def.name?.value ?? "");
      expect(rec).toBeDefined();
      expect(rec?.kind).toBe(def.operation);
      expect(rec?.requiredPaths).toEqual([]);
    }
    expect(opsYaml.operations).toHaveLength(files.length);
  });

  test("operations.yaml passes the validator and the JSON schema", () => {
    expect(validateOperations(opsYaml).ok).toBe(true);
    const schema = JSON.parse(
      readFileSync(join(specDir, "schema", "operations.schema.json"), "utf8"),
    );
    const validate = new Ajv({ allErrors: true }).compile(schema as object);
    expect(validate(opsYaml)).toBe(true);
  });

  test("seeded records never claim VERIFIED-live", () => {
    expect(JSON.stringify(opsYaml)).not.toContain("VERIFIED-live");
  });
});
