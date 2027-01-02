import { NODE_DEFAULTS } from "#lib/common/constants";
import { withFailureChoice } from "#lib/common/nodes";
import type {
  NodeConfigMap,
  NodeKind,
  WorkflowNodeData,
  WorkflowEdge,
  WorkflowNode,
} from "#lib/common/types";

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

/** Settings of Git nodes that find the provider, server and token from the address in `repo`. */
export const BY_ADDRESS = { provider: "auto", tokenSecret: "" } as const;

/**
 * Code that takes the address on the input's first line. The Git node finds out what it's the address of; here it only
 * has to be one word that fits into a JSON text.
 */
export const firstLineAddress = (example: string) => String.raw`const [address] = input.trim().split("\n");
if (!/^[^\s"\\{}]*\/[^\s"\\{}]*$/.test(address.trim())) {
  throw new Error("Enter ${example}.");
}

return address.trim();`;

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

/** The same node, set to go on with the error as its output when it fails. */
export const goingOn = (node: WorkflowNode): WorkflowNode => ({
  ...node,
  data: withFailureChoice(node.data, "go-on"),
});
