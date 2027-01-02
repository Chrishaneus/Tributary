import type {
  PendingApproval,
  MessageSource,
  RunEvent,
  Workflow,
  RunTrigger,
} from "#lib/common/types";
import type { Cron } from "croner";

export type Emit = (event: RunEvent) => void;

/** One connected input of a node: which node it came from, and what that node produced. */
export interface NodeInput {
  nodeId: string;
  label: string;
  output: string;
}

/** What the code behind a node returns: its text, and details for the run's record. */
export interface TextResult {
  text: string;
  meta: Record<string, unknown>;
}

export interface NodeResult {
  output: string;
  meta?: Record<string, unknown>;
  /** For If nodes: the handle ("true" / "false") that carries data onward. */
  branch?: string;
  /** In "once per item" mode: what this adds to the item, which goes on with them, instead of the output alone. */
  itemFields?: Record<string, unknown>;
}

/** What every node in one run shares. */
export interface RunContext {
  /** Each finished node's output, by node id. */
  outputs: Map<string, string>;
  /** The run input given when the run started, if any. */
  triggerInput: string | undefined;
  /** The message that started the run, if one did. */
  message?: MessageSource;
  emit: Emit;
  /** defaultModel: the workflow's model for nodes that don't choose one. */
  workflow: {
    id: string;
    name: string;
    defaultModel?: string;
  };
  /** Ids of the workflows that called this one through Call workflow nodes, outermost first. */
  callStack: string[];
}

export interface RunSummary {
  ok: boolean;
  /** Output results keyed by the output node's result label (or its id when labels repeat). */
  results: Record<string, string>;
  error?: string;
}

/** Values for `{{item}}` and `{{index}}` while a node runs once per list item. */
export type ItemVariables = {
  item: string;
  index: string;
};

export interface RecordedRun {
  workflow: Workflow;
  input: string;
  trigger: RunTrigger;
  /** The message that started it, for the trigger "message". */
  message?: MessageSource;
  signal: AbortSignal;
}

export interface RunOptions {
  workflow: Workflow;
  triggerInput?: string;
  message?: MessageSource;
  emit: Emit;
  signal: AbortSignal;
  /** The ids of the workflows that called this one, outermost first. */
  callStack: string[];
}

/** An approval waiting for a person, and how to answer it. */
export interface WaitingApproval {
  info: PendingApproval;
  resolve: (decision: { approved: boolean; note: string }) => void;
}

/** A scheduled workflow's job, and the runs of it under way (so they can be stopped). */
export interface ScheduledJob {
  cron: Cron;
  /** The workflow's name, for the log. */
  name: string;
  /** What the job was started for: its pattern and input. */
  schedule: string;
  running: Set<AbortController>;
}
