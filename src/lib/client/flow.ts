import type { Node } from "@xyflow/svelte";
import type { WorkflowNodeData } from "#lib/common/types.ts";

export type FlowNode = Node<WorkflowNodeData, "workflow">;

export interface RunLogEntry {
  time: string;
  text: string;
  kind: "info" | "error" | "success";
  /** More to show when the entry is opened, such as a tool call's arguments and result. */
  details?: string;
}

export const DRAG_MIME = "application/x-workflow-node";
