import type { RunEvent } from "#lib/shared/types.ts";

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
  branch?: "true" | "false";
}
