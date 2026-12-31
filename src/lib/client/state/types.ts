import type { NodeStatus, ToolCallRecord } from "#lib/common/types.ts";

export interface NodeRunState {
  status: NodeStatus;
  /** What the node received, possibly shortened. */
  input?: string;
  output: string;
  /** Summary of Claude's reasoning, when the node shows thinking. */
  thinking?: string;
  error?: string;
  meta?: Record<string, unknown>;
  /** The output the node passed its data down, for branching nodes and handled failures. */
  branch?: string;
  /** Tool calls the node made, with their arguments and results. */
  toolCalls?: ToolCallRecord[];
}
