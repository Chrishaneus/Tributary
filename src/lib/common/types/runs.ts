import type { Issue } from "#lib/common/validation.ts";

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
  /** `input` is what the node received, shortened to INPUT_PREVIEW_CHARS. */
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
  /** handled: the node has an error branch, so the run goes on down that branch. */
  | {
      type: "node-error";
      nodeId: string;
      error: string;
      handled?: boolean;
    }
  | {
      type: "run-end";
      ok: boolean;
      outputs: Record<string, string>;
      error?: string;
      issues?: Issue[];
    };

/** What started a run. */
export type RunTrigger = "editor" | "webhook" | "schedule" | "mcp";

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
  outputs: Record<string, string>;
  nodes: Record<string, NodeRecord>;
}

export type RunSummary = Omit<RunRecord, "nodes" | "outputs" | "input">;

/** Runs kept per workflow by default; older ones are deleted. RUNS_KEEP_PER_WORKFLOW changes it. */
export const MAX_RUNS_PER_WORKFLOW = 200;

/** Node inputs longer than this are shortened in run events and history. */
export const INPUT_PREVIEW_CHARS = 20_000;

export const previewOf = (text: string) =>
  text.length > INPUT_PREVIEW_CHARS
    ? `${text.slice(0, INPUT_PREVIEW_CHARS)}\n… (${text.length - INPUT_PREVIEW_CHARS} more characters)`
    : text;

/** One tool call inside a node, with its arguments and result shortened. Older runs only have name and ok. */
export interface ToolCallRecord {
  name: string;
  ok: boolean;
  /** The arguments as JSON. */
  input?: string;
  /** What the tool returned, or why it failed. */
  result?: string;
}

/** Tool call arguments and results longer than this are shortened in run events and history. */
export const TOOL_PREVIEW_CHARS = 4_000;

const shorten = (text: string) =>
  text.length > TOOL_PREVIEW_CHARS
    ? `${text.slice(0, TOOL_PREVIEW_CHARS)}\n… (${text.length - TOOL_PREVIEW_CHARS} more characters)`
    : text;

export function toolCallRecord({
  name,
  ok,
  input,
  result,
}: {
  name: string;
  ok: boolean;
  input: unknown;
  result: string;
}): ToolCallRecord {
  return { name, ok, input: shorten(JSON.stringify(input ?? {}, null, 2)), result: shorten(result) };
}
