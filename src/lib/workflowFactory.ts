import type { Edge } from "@xyflow/svelte";
import { NODE_DEFAULTS } from "#lib/defaults.ts";
import type { FlowNode } from "#lib/flow.ts";
import type { ClaudeConfig, NodeKind, Workflow, WorkflowEdge, WorkflowNode, WorkflowNodeData } from "#lib/types.ts";

export const shortId = () => Math.random().toString(36).slice(2, 7);
export const newWorkflowId = () => `wf-${Date.now().toString(36)}${shortId()}`;

/** A new node of the given kind with default settings. Claude nodes get `model`. */
export function makeNode(kind: NodeKind, position: { x: number; y: number }, model: string): FlowNode {
  const defaults = NODE_DEFAULTS[kind];
  const config = kind === "claude" ? { ...(defaults.config as ClaudeConfig), model } : { ...defaults.config };
  return {
    id: `${kind}-${shortId()}`,
    type: "workflow",
    position,
    data: { kind, label: defaults.label, config } as WorkflowNodeData,
  };
}

/** A new workflow starts as: trigger → Claude → output. */
export function starterWorkflow(model: string): Workflow {
  const trigger = makeNode("trigger", { x: 0, y: 0 }, model);
  const claude = makeNode("claude", { x: 280, y: 0 }, model);
  const output = makeNode("output", { x: 560, y: 0 }, model);
  return {
    id: newWorkflowId(),
    name: "Untitled workflow",
    description: "",
    nodes: [trigger, claude, output] as WorkflowNode[],
    edges: [
      { id: `e-${shortId()}`, source: trigger.id, target: claude.id },
      { id: `e-${shortId()}`, source: claude.id, target: output.id },
    ],
  };
}

export type WorkflowMeta = Omit<Workflow, "nodes" | "edges" | "updatedAt">;

/** Builds a plain Workflow from the editor's state, dropping canvas-only fields such as `selected`. */
export function toWorkflow(meta: WorkflowMeta, nodes: FlowNode[], edges: Edge[]): Workflow {
  return {
    ...meta,
    nodes: nodes.map(({ id, position, data }) => ({ id, type: "workflow", position, data })) as WorkflowNode[],
    edges: edges.map(({ id, source, target, sourceHandle, targetHandle }) => ({
      id,
      source,
      target,
      sourceHandle,
      targetHandle,
    })) as WorkflowEdge[],
  };
}

/** Approximate space a node takes on the canvas, with a margin. */
const NODE_BOX = { width: 240, height: 100 };
/** Horizontal step between a node and the one placed after it. */
export const COLUMN_GAP = 280;

const overlaps = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.abs(a.x - b.x) < NODE_BOX.width && Math.abs(a.y - b.y) < NODE_BOX.height;

/** Moves a position down until it doesn't overlap any existing node. */
export function freeSpot(preferred: { x: number; y: number }, existing: { position: { x: number; y: number } }[]) {
  const spot = { ...preferred };
  for (let i = 0; i < 200 && existing.some((n) => overlaps(n.position, spot)); i++) spot.y += NODE_BOX.height + 10;
  return spot;
}
