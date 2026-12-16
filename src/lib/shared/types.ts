// Types shared by the web app and the server.

import type { Issue } from "#lib/shared/validation.ts";

export type NodeKind =
  | "trigger"
  | "claude"
  | "http"
  | "git"
  | "browser"
  | "template"
  | "condition"
  | "split"
  | "filter"
  | "json"
  | "wait"
  | "merge"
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
  /** "json" makes Claude answer with JSON that matches `jsonSchema` (structured outputs). */
  outputFormat: "text" | "json";
  /** JSON Schema text, used when outputFormat is "json". */
  jsonSchema: string;
  /** Stream a summary of Claude's reasoning to the canvas. */
  showThinking: boolean;
  /** Let Claude search the web (Anthropic-hosted tool). */
  webSearch: boolean;
  /** Let Claude fetch web pages whose URLs appear in the prompt or search results (Anthropic-hosted tool). */
  webFetch: boolean;
  /** Extra attempts after a failure (0 = none). */
  retries: number;
  /** Seconds before an attempt is stopped (0 = no limit). */
  timeoutSeconds: number;
  /** Run once per item of a JSON list input, with {{item}} and {{index}}. */
  forEach: boolean;
}

export interface HttpConfig {
  method: "GET" | "POST" | "PUT" | "DELETE";
  url: string;
  headers: string; // JSON object as text
  body: string;
  /** Extra attempts after a failure (0 = none). */
  retries: number;
  /** Seconds before an attempt is stopped (0 = the 30-second default). */
  timeoutSeconds: number;
  /** Turn an HTML response into readable text (title, paragraphs, links). */
  extractText: boolean;
  /** Run once per item of a JSON list input, with {{item}} and {{index}}. */
  forEach: boolean;
}

export interface TemplateConfig {
  template: string;
  /** Run once per item of a JSON list input, with {{item}} and {{index}}. */
  forEach: boolean;
}

export interface ConditionConfig {
  /** "field" parses the input as JSON and compares one field (`field`, dot-separated path) to `value`. */
  mode: "contains" | "equals" | "regex" | "field";
  value: string;
  field: string;
  caseSensitive: boolean;
}

export interface GitConfig {
  provider: "github" | "gitlab";
  /** API base URL for self-hosted servers; empty for github.com / gitlab.com. */
  baseUrl: string;
  action: "get-file" | "list-issues" | "get-pr" | "create-issue" | "comment";
  /** owner/name on GitHub, group/name on GitLab. */
  repo: string;
  path: string;
  /** Branch, tag or commit for get-file; empty for the default branch. */
  ref: string;
  /** Issue or pull/merge request number. */
  number: string;
  title: string;
  body: string;
  /** Secret holding the token: "GITHUB_TOKEN" reads SECRET_GITHUB_TOKEN. Empty for no token. */
  tokenSecret: string;
}

export interface BrowserConfig {
  url: string;
  /** text: rendered page text; html: the page's HTML; selector: text of matching elements; links: the page's links. */
  action: "text" | "html" | "selector" | "links";
  /** CSS selector for the "selector" action. */
  selector: string;
  /** Optional CSS selector to wait for before reading the page. */
  waitFor: string;
  /** Extra attempts after a failure (0 = none). */
  retries: number;
  /** Seconds before an attempt is stopped (0 = no limit beyond the 30-second page load). */
  timeoutSeconds: number;
}

/** Keeps the items of a JSON list that pass the same tests as an If node. */
export interface FilterConfig extends ConditionConfig {
  /** Keep the items that match, or the ones that don't. */
  keep: "matching" | "non-matching";
}

export interface MergeConfig {
  /**
   * object: a JSON object keyed by each input node's name; list: a JSON list of the inputs;
   * text: the inputs joined with `separator`.
   */
  mode: "object" | "list" | "text";
  separator: string;
}

export interface WaitConfig {
  /** How long to wait before passing the input on. */
  seconds: number;
}

export interface SplitConfig {
  /** lines: one item per line; separator: split on `separator`; json: the input is already a JSON array. */
  mode: "lines" | "separator" | "json";
  separator: string;
}

export interface JsonConfig {
  /** Dot-separated path to pick, for example "items.0.title". Empty keeps the whole value. */
  path: string;
  /** Format objects and lists with indentation. */
  pretty: boolean;
}

export interface OutputConfig {
  label: string;
}

export interface NodeConfigMap {
  trigger: TriggerConfig;
  claude: ClaudeConfig;
  http: HttpConfig;
  git: GitConfig;
  browser: BrowserConfig;
  template: TemplateConfig;
  condition: ConditionConfig;
  split: SplitConfig;
  json: JsonConfig;
  wait: WaitConfig;
  merge: MergeConfig;
  filter: FilterConfig;
  output: OutputConfig;
}

/** Data of one node kind. */
export interface NodeDataOf<K extends NodeKind> {
  kind: K;
  label: string;
  config: NodeConfigMap[K];
  [key: string]: unknown;
}

/**
 * Node data, as a union over node kinds: checking `data.kind` tells TypeScript which settings
 * `data.config` holds, so no casts are needed.
 */
export type WorkflowNodeData = { [K in NodeKind]: NodeDataOf<K> }[NodeKind];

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
  /** Present when the workflow can be started by POST /api/hooks/<id> with this token. */
  webhook?: { token: string };
  /** Runs the saved workflow on a cron schedule while the server is running. */
  schedule?: { enabled: boolean; cron: string; input: string };
}

export interface Preset extends Workflow {
  category: string;
}

export type NodeStatus = "pending" | "running" | "success" | "error" | "skipped";

/** Events streamed from POST /api/run as newline-delimited JSON. */
export type RunEvent =
  | { type: "run-start"; runId: string }
  /** `input` is what the node received, shortened to INPUT_PREVIEW_CHARS. */
  | { type: "node-start"; nodeId: string; input?: string }
  | { type: "node-delta"; nodeId: string; text: string }
  | { type: "node-thinking"; nodeId: string; text: string }
  | { type: "node-end"; nodeId: string; output: string; meta?: Record<string, unknown> }
  | { type: "node-skip"; nodeId: string }
  | { type: "node-retry"; nodeId: string; attempt: number; error: string }
  | { type: "node-error"; nodeId: string; error: string }
  | { type: "run-end"; ok: boolean; outputs: Record<string, string>; error?: string; issues?: Issue[] };

/** What started a run. */
export type RunTrigger = "editor" | "webhook" | "schedule";

export interface NodeRecord {
  status: NodeStatus;
  input?: string;
  output?: string;
  error?: string;
  meta?: Record<string, unknown>;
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

/** Node inputs longer than this are shortened in run events and history. */
export const INPUT_PREVIEW_CHARS = 20_000;

export const previewOf = (text: string) =>
  text.length > INPUT_PREVIEW_CHARS
    ? `${text.slice(0, INPUT_PREVIEW_CHARS)}\n… (${text.length - INPUT_PREVIEW_CHARS} more characters)`
    : text;
