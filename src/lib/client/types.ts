import type { Edge, Node } from "@xyflow/svelte";
import type { Workflow, WorkflowNodeData } from "#lib/common/types.ts";

export type FlowNode = Node<WorkflowNodeData, "workflow">;

export interface RunLogEntry {
  time: string;
  text: string;
  kind: "info" | "error" | "success";
  /** More to show when the entry is opened, such as a tool call's arguments and result. */
  details?: string;
}

export type WorkflowMeta = Omit<Workflow, "nodes" | "edges" | "updatedAt">;

/** Nodes and the connections between them, copied from the canvas. */
export interface Clip {
  nodes: FlowNode[];
  edges: Edge[];
}
