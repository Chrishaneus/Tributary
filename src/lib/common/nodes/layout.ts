import { COLUMN_WIDTH, ROW_HEIGHT } from "#lib/common/constants";
import { connectionsOf, topologicalOrder } from "#lib/common/nodes/graph.ts";
import type {
  WorkflowEdge,
  WorkflowNode,
  Point,
} from "#lib/common/types";

/**
 * Arranges nodes left to right: each node goes one column after its furthest input, and the nodes in a
 * column are ordered by the average row of their inputs to keep lines from crossing. Returns new
 * positions by node id. Workflows with a loop keep their positions.
 */
export function autoLayout(
  nodes: Pick<WorkflowNode, "id" | "position">[],
  edges: Pick<WorkflowEdge, "source" | "target">[],
): Map<string, Point> {
  const { byId, into } = connectionsOf({
    nodes,
    edges,
  });
  const sourcesOf = (id: string) =>
    (into.get(id) ?? []).map((edge) => edge.source).filter((source) => byId.has(source));
  let order: { id: string }[];
  try {
    order = topologicalOrder({
      nodes: nodes as WorkflowNode[],
      edges: edges as WorkflowEdge[],
    });
  } catch {
    return new Map(nodes.map((node) => [node.id, node.position]));
  }

  const column = new Map<string, number>();
  for (const { id } of order) {
    const inputs = sourcesOf(id).map((source) => column.get(source) ?? 0);
    column.set(id, inputs.length ? Math.max(...inputs) + 1 : 0);
  }

  const columns: string[][] = [];
  for (const { id } of order) {
    (columns[column.get(id)!] ??= []).push(id);
  }

  const row = new Map<string, number>();
  for (const ids of columns) {
    const weight = (id: string) => {
      const parents = sourcesOf(id)
        .filter((source) => row.has(source))
        .map((source) => row.get(source)!);
      // Nodes without placed inputs keep their current top-to-bottom order.
      return parents.length
        ? parents.reduce((first, second) => first + second, 0) / parents.length
        : byId.get(id)!.position.y / ROW_HEIGHT;
    };

    // Ties (for example both branches of an If) keep their current top-to-bottom order.
    const sorted = [...ids].sort(
      (first, second) => weight(first) - weight(second) || byId.get(first)!.position.y - byId.get(second)!.position.y,
    );

    // Center each column on the same line.
    sorted.forEach((id, i) => row.set(id, i - (sorted.length - 1) / 2));
  }

  return new Map(
    nodes.map((node) => [
      node.id,
      { x: column.get(node.id)! * COLUMN_WIDTH, y: Math.round(row.get(node.id)! * ROW_HEIGHT) },
    ]),
  );
}
