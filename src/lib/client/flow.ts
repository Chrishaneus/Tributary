import type { Node } from "@xyflow/svelte";
import type { WorkflowNodeData } from "#lib/shared/types.ts";

export type FlowNode = Node<WorkflowNodeData, "workflow">;

export interface RunLogEntry {
  time: string;
  text: string;
  kind: "info" | "error" | "success";
}

export const DRAG_MIME = "application/x-workflow-node";
