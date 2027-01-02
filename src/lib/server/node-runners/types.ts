import type {
  ItemVariables,
  NodeInput,
  NodeResult,
  RunContext,
} from "#lib/server/engine/types.ts";
import type {
  NodeConfigMap,
  NodeKind,
  TestMessageKind,
  WorkflowNode,
} from "#lib/common/types";

/** One node's run: what it works on, and what its run shares. */
export interface NodeRun {
  node: WorkflowNode;
  input: string;
  /** What each connected node gave, for the kinds that keep them apart. */
  inputs: NodeInput[];
  /** The outputs placeholders can name, with the connected inputs under their own names. */
  outputs: Map<string, string>;
  context: RunContext;
  signal: AbortSignal;
  variables?: ItemVariables;
  /** Fills in a setting's placeholders. */
  fill: (text: string) => string;
}

/** The part of a run that sending a message uses, which a test message has too. */
export type MessageRun = Pick<NodeRun, "input" | "signal" | "fill">;

/** Does the work of one node kind. */
export type NodeRunner<K extends NodeKind> = (
  config: NodeConfigMap[K],
  run: NodeRun,
) => NodeResult | Promise<NodeResult>;

export type RunnersOf<Kinds extends NodeKind> = { [K in Kinds]: NodeRunner<K> };

/** The runners of the kinds that send messages, which need less than a whole run. */
export type MessageRunners = {
  [K in TestMessageKind]: (config: NodeConfigMap[K], run: MessageRun) => Promise<NodeResult>;
};
