import type { WorkflowMeta, Clip, FlowNode } from "#lib/client/types.ts";
import type { Edge } from "@xyflow/svelte";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { NodeKind, Workflow, WorkflowEdge, WorkflowNode, WorkflowNodeData, Point } from "#lib/common/types.ts";

export const shortId = () => Math.random().toString(36).slice(2, 7);
export const newWorkflowId = () => `wf-${Date.now().toString(36)}${shortId()}`;

/** A new node of the given kind with default settings (Claude nodes use the workflow's default model). */
export function makeNode(
  kind: NodeKind,
  position: Point,
): FlowNode {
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
export function withDefaultSettings<
  N extends {
    data: {
      kind: string;
      config: unknown;
    };
  },
>(nodes: N[]): N[] {
  return nodes.map((node) => {
    const defaults = NODE_DEFAULTS[node.data.kind as NodeKind];
    if (!defaults) {
      return node;
    }

    const config = { ...structuredClone(defaults.config), ...(node.data.config as object) };

    return { ...node, data: { ...node.data, config } };
  });
}

/** A new workflow starts as: trigger → Claude → output. */
export function starterWorkflow(): Workflow {
  const trigger = makeNode("trigger", {
    x: 0,
    y: 0,
  });
  const claude = makeNode("claude", {
    x: 280,
    y: 0,
  });
  const output = makeNode("output", {
    x: 560,
    y: 0,
  });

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

/** Builds a plain Workflow from the editor's state, dropping canvas-only fields such as `selected`. */
export function toWorkflow(
  meta: WorkflowMeta,
  nodes: FlowNode[],
  edges: Edge[],
): Workflow {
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

const overlaps = (
  first: Point,
  second: Point,
) => Math.abs(first.x - second.x) < NODE_BOX.width && Math.abs(first.y - second.y) < NODE_BOX.height;

/** Moves a position down until it doesn't overlap any existing node. */
export function freeSpot(
  preferred: Point,
  existing: {
    position: Point;
  }[],
) {
  const spot = { ...preferred };
  for (let i = 0; i < 200 && existing.some((node) => overlaps(node.position, spot)); i++) {
    spot.y += NODE_BOX.height + 10;
  }

  return spot;
}

/** Copies the given nodes and every connection that runs between two of them. */
export function copyNodes(
  nodes: FlowNode[],
  edges: Edge[],
  ids: Set<string>,
): Clip {
  return structuredClone({
    nodes: nodes
      .filter((node) => ids.has(node.id))
      .map(({ id, type, position, data }) => ({ id, type, position, data })),
    edges: edges
      .filter((edge) => ids.has(edge.source) && ids.has(edge.target))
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
export function pasteClip(
  clip: Clip,
  offset: number,
): Clip {
  const newIds = new Map(clip.nodes.map((node) => [node.id, `${node.data.kind}-${shortId()}`]));
  const renameReferences = (data: FlowNode["data"]) =>
    JSON.parse(
      JSON.stringify(data).replace(/\{\{\s*node\.([\w-]+)\s*\}\}/g, (match, id: string) =>
        newIds.has(id) ? `{{node.${newIds.get(id)}}}` : match,
      ),
    ) as FlowNode["data"];

  return {
    nodes: clip.nodes.map((node) => ({
      ...node,
      id: newIds.get(node.id)!,
      position: { x: node.position.x + offset, y: node.position.y + offset },
      data: renameReferences(node.data),
      selected: true,
    })),
    edges: clip.edges.map((edge) => ({
      ...edge,
      id: `e-${shortId()}`,
      source: newIds.get(edge.source)!,
      target: newIds.get(edge.target)!,
    })),
  };
}
