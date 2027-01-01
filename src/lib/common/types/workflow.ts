import type { MessageTrigger } from "#lib/common/types/messaging.ts";
import type { WorkflowNodeData } from "#lib/common/types/nodes.ts";

/** A place on the canvas. */
export interface Point {
  x: number;
  y: number;
}

export interface WorkflowNode {
  id: string;
  type: "workflow";
  position: Point;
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

/** A workflow's nodes and connections, looked up by node id; made by connectionsOf. */
export interface Connections<N = WorkflowNode, E = WorkflowEdge> {
  byId: Map<string, N>;
  /** The connections into each node that has some, in their order in the workflow. */
  into: Map<string, E[]>;
  /** The connections out of each node that has some. */
  from: Map<string, E[]>;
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
  schedule?: {
    enabled: boolean;
    cron: string;
    input: string;
  };
  /** Runs the saved workflow for each message a bot gets, while the server is running. */
  messages?: MessageTrigger;
  /** Offers the saved workflow as a tool to MCP clients through /mcp. */
  mcp?: { enabled: boolean };
  /** The model of Claude, Classify and Agent nodes that don't choose their own; empty or missing for the server's. */
  defaultModel?: string;
}

export interface Preset extends Workflow {
  category: string;
}

export interface WorkflowDiff {
  renamed?: {
    from: string;
    to: string;
  };
  describedDifferently: boolean;
  /** Labels of the nodes added and removed. */
  added: string[];
  removed: string[];
  /** Nodes kept but changed: the label, and what changed (settings by name). */
  changed: {
    label: string;
    what: string[];
  }[];
  connections: {
    added: number;
    removed: number;
  };
}

/** The parts of a workflow that two versions of it are compared by. */
export type WorkflowShape = Pick<Workflow, "name" | "description" | "nodes" | "edges">;
