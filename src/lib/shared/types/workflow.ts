import type { WorkflowNodeData } from "#lib/shared/types/nodes.ts";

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
