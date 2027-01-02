import type {
  NodeStatus,
  ToolCallRecord,
  RunEvent,
} from "#lib/common/types";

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
  /** Whether the run went on with the error as the node's output. */
  wentOn?: boolean;
  /** Tool calls the node made, with their arguments and results. */
  toolCalls?: ToolCallRecord[];
}

export type RunEventOf<Type extends RunEvent["type"]> = Extract<RunEvent, { type: Type }>;

export interface RunLogEntry {
  time: string;
  text: string;
  kind: "info" | "error" | "success";
  /** More to show when the entry is opened, such as a tool call's arguments and result. */
  details?: string;
}

/** A run that's going, with what happened in it so far. */
export interface LiveRun {
  startedAt: string;
  /** The nodes the workflow had when the run started. */
  nodeIds: string[];
  events: {
    time: string;
    event: RunEvent;
  }[];
  controller: AbortController;
}
