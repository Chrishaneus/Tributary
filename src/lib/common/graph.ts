import type { Workflow, WorkflowNode } from "#lib/common/types.ts";

export class WorkflowLoopError extends Error {
  constructor() {
    super("The workflow contains a loop. Remove the connection that points back to an earlier node.");
  }
}

/** Orders nodes so each comes after everything feeding into it. Throws WorkflowLoopError on cycles. */
export function topologicalOrder(workflow: Pick<Workflow, "nodes" | "edges">): WorkflowNode[] {
  const byId = new Map(workflow.nodes.map((node) => [node.id, node]));
  const edges = workflow.edges.filter((edge) => byId.has(edge.source) && byId.has(edge.target));
  const inDegree = new Map(workflow.nodes.map((node) => [node.id, 0]));
  for (const edge of edges) {
    inDegree.set(edge.target, (inDegree.get(edge.target) ?? 0) + 1);
  }

  const queue = workflow.nodes.filter((node) => inDegree.get(node.id) === 0);
  const order: WorkflowNode[] = [];
  while (queue.length) {
    const node = queue.shift()!;

    order.push(node);

    for (const edge of edges.filter((edge) => edge.source === node.id)) {
      const remaining = (inDegree.get(edge.target) ?? 0) - 1;

      inDegree.set(edge.target, remaining);
      if (remaining === 0) {
        queue.push(byId.get(edge.target)!);
      }
    }
  }

  if (order.length !== workflow.nodes.length) {
    throw new WorkflowLoopError();
  }

  return order;
}

/** Every node that feeds into `nodeId`, directly or indirectly. */
export function upstreamOf(
  workflow: Pick<Workflow, "edges">,
  nodeId: string,
): Set<string> {
  const seen = new Set<string>();
  const stack = [nodeId];
  while (stack.length) {
    const current = stack.pop()!;
    for (const edge of workflow.edges) {
      if (edge.target === current && !seen.has(edge.source)) {
        seen.add(edge.source);
        stack.push(edge.source);
      }
    }
  }

  return seen;
}

/** Node ids referenced as `{{node.<id>}}` in a piece of text. */
export function referencedNodeIds(text: string): string[] {
  // A field after the id, as in {{node.pick.model}}, still refers to that node.
  return [...text.matchAll(/\{\{\s*node\.([\w-]+)(?:\.[\w.-]+)?\s*\}\}/g)].map(([, id]) => id);
}

/** The names (or ids) in a text's `{{inputs.<name>}}` placeholders. */
export function referencedInputNames(text: string): string[] {
  return [...text.matchAll(/\{\{\s*inputs\.([^{}]+?)\s*\}\}/g)].map(([, name]) => name.trim());
}

/** The nodes connected straight into `nodeId`, once each, in the order of their connections. */
export function inputNodes<N extends { id: string }>(
  workflow: {
    nodes: N[];
    edges: {
      source: string;
      target: string;
    }[];
  },
  nodeId: string,
): N[] {
  const ids = [...new Set(workflow.edges.filter((edge) => edge.target === nodeId).map((edge) => edge.source))];
  return ids.map((id) => workflow.nodes.find((node) => node.id === id)).filter((node): node is N => Boolean(node));
}
