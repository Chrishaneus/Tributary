import { NODE_DEFAULTS } from "#lib/common/constants";
import type {
  NodeConfigMap,
  NodeKind,
  WorkflowNodeData,
  RunEvent,
  Workflow,
  WorkflowEdge,
  WorkflowNode,
} from "#lib/common/types";

/** A node of `kind` with its default settings and these changes. */
export function node<K extends NodeKind>(
  id: string,
  kind: K,
  config: Partial<NodeConfigMap[K]> = {},
): WorkflowNode {
  return {
    id,
    type: "workflow",
    position: { x: 0, y: 0 },
    data: { kind, label: id, config: { ...NODE_DEFAULTS[kind].config, ...config } } as WorkflowNodeData,
  };
}

export function edge(
  source: string,
  target: string,
  sourceHandle?: string,
): WorkflowEdge {
  return { id: `${source}-${target}-${sourceHandle ?? ""}`, source, target, sourceHandle: sourceHandle ?? null };
}

export function makeWorkflow(
  nodes: WorkflowNode[],
  edges: WorkflowEdge[],
): Workflow {
  return { id: "test", name: "Test", description: "", nodes, edges };
}

/** Collects emitted events so a test can inspect them after the run. */
export function recorder() {
  const events: RunEvent[] = [];
  return {
    events,
    emit: (event: RunEvent) => events.push(event),
    end: () => events.find((event) => event.type === "run-end") as Extract<RunEvent, { type: "run-end" }>,
    statusOf: (id: string) => {
      const last = [...events]
        .reverse()
        .find((event) => "nodeId" in event && event.nodeId === id && event.type !== "node-delta");
      return last?.type;
    },
  };
}
