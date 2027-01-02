import type {
  Connections,
  Workflow,
  WorkflowNode,
} from "#lib/common/types";

export class WorkflowLoopError extends Error {
  constructor() {
    super("The workflow contains a loop. Remove the connection that points back to an earlier node.");
  }
}

function addTo<T>(
  lists: Map<string, T[]>,
  key: string,
  item: T,
) {
  const list = lists.get(key);
  if (list) {
    list.push(item);
  } else {
    lists.set(key, [item]);
  }
}

/** Looks up a workflow's nodes and connections by node, so going through them needn't search every list. */
export function connectionsOf<
  N extends { id: string },
  E extends {
    source: string;
    target: string;
  },
>({
  nodes,
  edges,
}: {
  nodes: N[];
  edges: E[];
}): Connections<N, E> {
  const byId = new Map<string, N>();
  for (const node of nodes) {
    // The first, when two nodes share an id.
    if (!byId.has(node.id)) {
      byId.set(node.id, node);
    }
  }

  const into = new Map<string, E[]>();
  const from = new Map<string, E[]>();
  for (const edge of edges) {
    addTo(into, edge.target, edge);
    addTo(from, edge.source, edge);
  }

  return { byId, into, from };
}

/** Orders nodes so each comes after everything feeding into it. Throws WorkflowLoopError on cycles. */
export function topologicalOrder(
  workflow: Pick<Workflow, "nodes" | "edges">,
  {
    byId,
    into,
    from,
  }: Connections = connectionsOf(workflow),
): WorkflowNode[] {
  // How many of each node's inputs aren't in the order yet.
  const waitingFor = new Map(
    workflow.nodes.map((node) => [node.id, (into.get(node.id) ?? []).filter((edge) => byId.has(edge.source)).length]),
  );
  const order = workflow.nodes.filter((node) => waitingFor.get(node.id) === 0);
  // The order grows while it's gone through.
  for (const node of order) {
    for (const { target } of from.get(node.id) ?? []) {
      const next = byId.get(target);
      if (!next) {
        continue;
      }

      const remaining = waitingFor.get(target)! - 1;

      waitingFor.set(target, remaining);
      if (remaining === 0) {
        order.push(next);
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
  { into }: Pick<Connections, "into">,
  nodeId: string,
): Set<string> {
  const seen = new Set<string>();
  const stack = [nodeId];
  while (stack.length) {
    for (const { source } of into.get(stack.pop()!) ?? []) {
      if (!seen.has(source)) {
        seen.add(source);
        stack.push(source);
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
  {
    byId,
    into,
  }: Pick<Connections<N>, "byId" | "into">,
  nodeId: string,
): N[] {
  const ids = new Set(into.get(nodeId)?.map((edge) => edge.source));
  return [...ids].map((id) => byId.get(id)).filter((node) => node !== undefined);
}
