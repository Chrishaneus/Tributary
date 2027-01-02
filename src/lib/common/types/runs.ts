import type { Issue } from "#lib/common/types/validation.ts";

// Run events, streamed while a workflow runs, and the records kept in run history.

export type NodeStatus = "pending" | "running" | "waiting" | "success" | "error" | "skipped";

/** A run waiting for a person to approve or reject (Approval node). */
export interface PendingApproval {
  id: string;
  workflowId: string;
  workflowName: string;
  nodeId: string;
  nodeLabel: string;
  message: string;
  createdAt: string;
  expiresAt: string;
}

/** Events streamed from POST /api/run as newline-delimited JSON. */
export type RunEvent =
  | {
      type: "run-start";
      runId: string;
    }
  /** `input` is what the node received, shortened to INPUT_PREVIEW_CHARACTERS. */
  | {
      type: "node-start";
      nodeId: string;
      input?: string;
    }
  | {
      type: "node-delta";
      nodeId: string;
      text: string;
    }
  | {
      type: "node-thinking";
      nodeId: string;
      text: string;
    }
  /** branch: the output a branching node (If, Switch, Classify, Approval) passed its data down. */
  | {
      type: "node-end";
      nodeId: string;
      output: string;
      meta?: Record<string, unknown>;
      branch?: string;
    }
  | {
      type: "node-skip";
      nodeId: string;
    }
  /** A step inside a node, such as an agent's tool call, for the run log. */
  | {
      type: "node-progress";
      nodeId: string;
      text: string;
    }
  /** A tool call inside a node finished (an Agent's, or an MCP tool node's call). */
  | {
      type: "node-tool-call";
      nodeId: string;
      call: ToolCallRecord;
    }
  | {
      type: "node-waiting";
      nodeId: string;
      approvalId: string;
      message: string;
    }
  | {
      type: "node-retry";
      nodeId: string;
      attempt: number;
      error: string;
    }
  /** handled: the run goes on, down the node's error branch or, with wentOn, with the error as the node's output. */
  | {
      type: "node-error";
      nodeId: string;
      error: string;
      handled?: boolean;
      wentOn?: boolean;
    }
  | {
      type: "run-end";
      ok: boolean;
      outputs: Record<string, string>;
      error?: string;
      issues?: Issue[];
    };

/** What started a run. */
export type RunTrigger = "editor" | "webhook" | "schedule" | "message" | "mcp";

export interface NodeRecord {
  status: NodeStatus;
  input?: string;
  output?: string;
  error?: string;
  meta?: Record<string, unknown>;
  /**
   * The output the node passed its data down: the branch a branching node took, or "error" when a
   * failure went down the error branch. Absent for other nodes, and in runs recorded before it existed.
   */
  branch?: string;
  /** Whether the run went on with the error as the node's output. */
  wentOn?: boolean;
  /** The node's tool calls, in the order they finished. */
  toolCalls?: ToolCallRecord[];
}

export interface RunRecord {
  id: string;
  workflowId: string;
  workflowName: string;
  trigger: RunTrigger;
  startedAt: string;
  finishedAt?: string;
  input: string;
  ok?: boolean;
  error?: string;
  /** The steps the run went on without, by name: failed ones, and those some of whose items failed. */
  failedSteps?: string[];
  outputs: Record<string, string>;
  nodes: Record<string, NodeRecord>;
}

export type RunSummary = Omit<RunRecord, "nodes" | "outputs" | "input">;

/** One tool call inside a node, with its arguments and result shortened. Older runs only have name and ok. */
export interface ToolCallRecord {
  name: string;
  ok: boolean;
  /** The arguments as JSON. */
  input?: string;
  /** What the tool returned, or why it failed. */
  result?: string;
}
