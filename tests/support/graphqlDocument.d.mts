export interface OperationDefinition {
  type: "query" | "mutation" | "subscription";
  name: string | null;
}
export function parseOperations(source: unknown): OperationDefinition[] | null;
export function classifyDocument(source: unknown): "read" | "write" | "unknown";
export function operationName(source: unknown): string | null;
