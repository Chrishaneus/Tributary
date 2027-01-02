// Where a generated workflow's nodes go on the canvas.
import type { Workflow, WorkflowNode } from "#lib/common/types";
import { autoLayout } from "#lib/common/nodes";

/** Positions: kept for nodes the current workflow already has, laid out left to right for the rest. */
export function layOut(
  workflow: Workflow,
  current?: Workflow,
): WorkflowNode[] {
  const laid = autoLayout(workflow.nodes, workflow.edges);
  const kept = new Map(current?.nodes.map((node) => [node.id, node.position]) ?? []);

  return workflow.nodes.map((node) => ({ ...node, position: kept.get(node.id) ?? laid.get(node.id) ?? node.position }));
}
