import { NODE_DEFAULTS } from "#lib/common/constants";
import type { NodeConfigMap, NodeKind, WorkflowNodeData, WorkflowEdge, WorkflowNode } from "#lib/common/types";

/** Builds a preset node with the kind's default settings plus `config`. */
export function node<K extends NodeKind>({
  id,
  kind,
  x,
  y,
  label,
  config = {},
}: {
  id: string;
  kind: K;
  x: number;
  y: number;
  label: string;
  config?: Partial<NodeConfigMap[K]>;
}): WorkflowNode {
  return {
    id,
    type: "workflow",
    position: { x, y },
    data: { kind, label, config: { ...NODE_DEFAULTS[kind].config, ...config } } as WorkflowNodeData,
  };
}

export function edge(
  source: string,
  target: string,
  sourceHandle?: "true" | "false" | "approved" | "rejected",
): WorkflowEdge {
  return { id: `${source}-${sourceHandle ?? "out"}-${target}`, source, target, sourceHandle: sourceHandle ?? null };
}

export const COLUMN_WIDTH = 280; // horizontal spacing between columns
