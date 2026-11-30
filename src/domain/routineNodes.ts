import type { PortableNode } from "../utils/types.js";

type ActionNode = Extract<PortableNode, { kind: "action" }>;

// Pure helpers over the portable routine tree.
export function actionsOf(node: PortableNode): ActionNode[] {
  return node.kind === "action" ? [node] : node.nodes.flatMap(actionsOf);
}

// Rebuilds the tree with each action's operationPayload replaced, in order and one at a time (the
// validate step is a request per action and must stay serial).
export async function mapActions(
  node: PortableNode,
  fn: (action: ActionNode) => Promise<Record<string, unknown>>,
): Promise<PortableNode> {
  if (node.kind === "action") return { ...node, operationPayload: await fn(node) };
  const nodes: PortableNode[] = [];
  for (const child of node.nodes) nodes.push(await mapActions(child, fn));
  return { kind: node.kind, nodes };
}
