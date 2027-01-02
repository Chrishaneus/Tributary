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

/** Headers for HTTP nodes that call GitHub's API. */
export const GITHUB_HEADERS = JSON.stringify({
  Accept: "application/vnd.github+json",
  Authorization: "Bearer {{secret.GITHUB_TOKEN}}",
  "Content-Type": "application/json",
});

const ROW_HEIGHT = 130; // vertical spacing between rows

/** A preset node at a column and row, for large presets that run over several lines. */
// eslint-disable-next-line max-params -- One line per node keeps a preset of many nodes readable.
export function gridNode<K extends NodeKind>(
  id: string,
  kind: K,
  [column, row]: [number, number],
  label: string,
  config: Partial<NodeConfigMap[K]> = {},
): WorkflowNode {
  return node({
    id,
    kind,
    x: column * COLUMN_WIDTH,
    y: row * ROW_HEIGHT,
    label,
    config,
  });
}

export function edge(
  source: string,
  target: string,
  sourceHandle?: "true" | "false" | "approved" | "rejected",
): WorkflowEdge {
  return { id: `${source}-${sourceHandle ?? "out"}-${target}`, source, target, sourceHandle: sourceHandle ?? null };
}

export const COLUMN_WIDTH = 280; // horizontal spacing between columns
