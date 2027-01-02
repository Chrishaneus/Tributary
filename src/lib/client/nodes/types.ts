import type {
  NodeConfigMap,
  NodeStatus,
  WorkflowNodeData,
} from "#lib/common/types";
import type { Edge, Node } from "@xyflow/svelte";

/** A node as the canvas holds it. */
export type FlowNode = Node<WorkflowNodeData, "workflow">;

export interface Graph {
  nodes: FlowNode[];
  edges: Edge[];
}

export type Alignment = "left" | "middle" | "top";

/** Nodes and the connections between them, copied from the canvas. */
export interface Clip {
  nodes: FlowNode[];
  edges: Edge[];
}

/**
 * What a connection did in the run on the canvas (live, or a past one from history):
 * - idle: no run to show, or the run hasn't got there yet;
 * - flowing: data went down it and the node it feeds is working on it now;
 * - taken: data went down it;
 * - untaken: its node finished, failed or was skipped without passing data down it.
 */
export type EdgeRunState = "idle" | "flowing" | "taken" | "untaken";

/** What the run says about one node; see NodeRunState. */
export interface NodeRun {
  status: NodeStatus;
  /** The output the node passed its data down, when it reported one. */
  branch?: string;
  wentOn?: boolean;
}

/** The arrowhead colors: a connection's own state, or selected, which wins. */
export type ArrowheadColor = "idle" | "selected" | "flowing" | "taken";

export interface RenamableNode {
  id: string;
  data: {
    label: string;
    config: unknown;
  };
}

/** The kinds of nodes that do one of several things, chosen with their Action setting. */
export type ActionKind = {
  [K in keyof NodeConfigMap]: NodeConfigMap[K] extends { action: string } ? K : never;
}[keyof NodeConfigMap];

/** A choice of an Action setting. */
export interface ActionOption<Action extends string> {
  value: Action;
  label: string;
}
