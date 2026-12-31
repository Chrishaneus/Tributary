import type { Edge, Node } from "@xyflow/svelte";
import type { WorkflowNodeData } from "#lib/common/types.ts";

/** A node as the canvas holds it. */
export type FlowNode = Node<WorkflowNodeData, "workflow">;

export interface Graph {
  nodes: FlowNode[];
  edges: Edge[];
}

export type Alignment = "left" | "middle" | "top";

/** Nodes and the connections between them, copied from the canvas. */
export interface Clip {
  nodes: FlowNode[];
  edges: Edge[];
}
