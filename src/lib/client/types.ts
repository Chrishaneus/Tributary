import type { Workflow } from "#lib/common/types.ts";

export interface RunLogEntry {
  time: string;
  text: string;
  kind: "info" | "error" | "success";
  /** More to show when the entry is opened, such as a tool call's arguments and result. */
  details?: string;
}

export type WorkflowMeta = Omit<Workflow, "nodes" | "edges" | "updatedAt">;
