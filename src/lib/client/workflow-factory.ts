import type { Edge } from "@xyflow/svelte";
import { NODE_DEFAULTS } from "#lib/common/node-catalog.ts";
import type { FlowNode } from "#lib/client/flow.ts";
import type { NodeKind, Workflow, WorkflowEdge, WorkflowNode, WorkflowNodeData } from "#lib/common/types.ts";

export const shortId = () => Math.random().toString(36).slice(2, 7);
export const newWorkflowId = () => `wf-${Date.now().toString(36)}${shortId()}`;

/** A new node of the given kind with default settings (Claude nodes use the workflow's default model). */
export function makeNode(kind: NodeKind, position: { x: number; y: number }): FlowNode {
  const defaults = NODE_DEFAULTS[kind];
  const config = structuredClone(defaults.config);
  return {
    id: `${kind}-${shortId()}`,
    type: "workflow",
    position,
    data: { kind, label: defaults.label, config } as WorkflowNodeData,
  };
}

/**
 * Nodes with every setting their kind has: a workflow saved, drafted or exported before a setting existed
 * (such as a Claude node from before providers) gets that setting's default, as the server does when it
 * runs or imports a workflow. Settings the node has are kept.
 */
export function withDefaultSettings<N extends { data: { kind: string; config: unknown } }>(nodes: N[]): N[] {
  return nodes.map((n) => {
    const defaults = NODE_DEFAULTS[n.data.kind as NodeKind];
    if (!defaults) return n;
    const config = { ...structuredClone(defaults.config), ...(n.data.config as object) };
    return { ...n, data: { ...n.data, config } };
  });
}

/** A new workflow starts as: trigger → Claude → output. */
export function starterWorkflow(): Workflow {
  const trigger = makeNode("trigger", { x: 0, y: 0 });
  const claude = makeNode("claude", { x: 280, y: 0 });
  const output = makeNode("output", { x: 560, y: 0 });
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
  // An empty default model is the same as none, and isn't stored.
  const { defaultModel, ...rest } = meta;
  return {
    ...rest,
    ...(defaultModel?.trim() ? { defaultModel: defaultModel.trim() } : {}),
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

/** Nodes and the connections between them, copied from the canvas. */
export interface Clip {
  nodes: FlowNode[];
  edges: Edge[];
}

/** Copies the given nodes and every connection that runs between two of them. */
export function copyNodes(nodes: FlowNode[], edges: Edge[], ids: Set<string>): Clip {
  return structuredClone({
    nodes: nodes.filter((n) => ids.has(n.id)).map(({ id, type, position, data }) => ({ id, type, position, data })),
    edges: edges
      .filter((e) => ids.has(e.source) && ids.has(e.target))
      .map(({ id, source, target, sourceHandle, targetHandle }) => ({
        id,
        source,
        target,
        sourceHandle,
        targetHandle,
      })),
  });
}

/**
 * Makes a pasteable copy of a clip: new ids, positions moved by `offset`, and `{{node.<id>}}` references
 * between the copied nodes pointed at the new copies.
 */
export function pasteClip(clip: Clip, offset: number): Clip {
  const newIds = new Map(clip.nodes.map((n) => [n.id, `${n.data.kind}-${shortId()}`]));
  const renameRefs = (data: FlowNode["data"]) =>
    JSON.parse(
      JSON.stringify(data).replace(/\{\{\s*node\.([\w-]+)\s*\}\}/g, (match, id: string) =>
        newIds.has(id) ? `{{node.${newIds.get(id)}}}` : match,
      ),
    ) as FlowNode["data"];
  return {
    nodes: clip.nodes.map((n) => ({
      ...n,
      id: newIds.get(n.id)!,
      position: { x: n.position.x + offset, y: n.position.y + offset },
      data: renameRefs(n.data),
      selected: true,
    })),
    edges: clip.edges.map((e) => ({
      ...e,
      id: `e-${shortId()}`,
      source: newIds.get(e.source)!,
      target: newIds.get(e.target)!,
    })),
  };
}
