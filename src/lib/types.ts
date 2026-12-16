// Types shared by the web app and the server.

import type { Issue } from "#lib/validate.ts";

export type NodeKind =
  | "trigger"
  | "claude"
  | "http"
  | "template"
  | "condition"
  | "output";

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface TriggerConfig {
  /** Default input used when a run is started without one. */
  sampleInput: string;
}

export interface ClaudeConfig {
  model: string;
  system: string;
  /** Prompt template. `{{input}}` is the joined output of upstream nodes; `{{node.<id>}}` is a specific node's output. */
  prompt: string;
  effort: Effort;
  maxTokens: number;
}

export interface HttpConfig {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers: string; // JSON object as text
  body: string;
}

export interface TemplateConfig {
  template: string;
}

export interface ConditionConfig {
  mode: "contains" | "equals" | "regex";
  value: string;
  caseSensitive: boolean;
}

export interface OutputConfig {
  label: string;
}

export interface NodeConfigMap {
  trigger: TriggerConfig;
  claude: ClaudeConfig;
  http: HttpConfig;
  template: TemplateConfig;
  condition: ConditionConfig;
  output: OutputConfig;
}

export interface WorkflowNodeData<K extends NodeKind = NodeKind> {
  kind: K;
  label: string;
  config: NodeConfigMap[K];
  [key: string]: unknown;
}

export interface WorkflowNode {
  id: string;
  type: "workflow";
  position: { x: number; y: number };
  data: WorkflowNodeData;
}

export interface WorkflowEdge {
  id: string;
  source: string;
  target: string;
  /** Condition nodes have "true" / "false" source handles. */
  sourceHandle?: string | null;
  targetHandle?: string | null;
}

export interface Workflow {
  id: string;
  name: string;
  description: string;
  nodes: WorkflowNode[];
  edges: WorkflowEdge[];
  updatedAt?: string;
}

export interface Preset extends Workflow {
  category: string;
}

export type NodeStatus = "pending" | "running" | "success" | "error" | "skipped";

/** Events streamed from POST /api/run as newline-delimited JSON. */
export type RunEvent =
  | { type: "run-start"; runId: string }
  | { type: "node-start"; nodeId: string }
  | { type: "node-delta"; nodeId: string; text: string }
  | { type: "node-end"; nodeId: string; output: string; meta?: Record<string, unknown> }
  | { type: "node-skip"; nodeId: string }
  | { type: "node-error"; nodeId: string; error: string }
  | { type: "run-end"; ok: boolean; outputs: Record<string, string>; error?: string; issues?: Issue[] };
