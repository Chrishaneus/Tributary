import type { RunEvent } from "#lib/common/types.ts";

export type Emit = (event: RunEvent) => void;

/** One connected input of a node: which node it came from, and what that node produced. */
export interface NodeInput {
  nodeId: string;
  label: string;
  output: string;
}

export interface NodeResult {
  output: string;
  meta?: Record<string, unknown>;
  /** For If nodes: the handle ("true" / "false") that carries data onward. */
  branch?: string;
}

/** What every node in one run shares. */
export interface RunContext {
  /** Each finished node's output, by node id. */
  outputs: Map<string, string>;
  /** The run input given when the run started, if any. */
  triggerInput: string | undefined;
  emit: Emit;
  /** defaultModel: the workflow's model for nodes that don't choose one. */
  workflow: { id: string; name: string; defaultModel?: string };
  /** Ids of the workflows that called this one through Call workflow nodes, outermost first. */
  callStack: string[];
}
