import type { Graph, Alignment } from "#lib/client/editor/types.ts";
import type { Edge } from "@xyflow/svelte";
import { branchesOf, hasErrorBranch } from "#lib/common/nodes/branches.ts";
import { ERROR_BRANCH } from "#lib/common/constants/branches.ts";
import type { FlowNode } from "#lib/client/types.ts";
import type { NodeKind, Point } from "#lib/common/types.ts";
import { COLUMN_GAP, copyNodes, freeSpot, makeNode, pasteClip, shortId } from "#lib/client/workflow-factory.ts";

/*
 * Editing actions behind the canvas menus. Each takes the current nodes and edges and returns new ones,
 * so the editor can apply them in one step (one undo step) and they can be tested without a canvas.
 */

/** Whether a node can have connections going out of it, and coming into it. */
export const hasOutput = (node: FlowNode) => node.data.kind !== "output";
export const hasInput = (node: FlowNode) => node.data.kind !== "trigger";

/** The outputs a node can be connected from: its branches (with the error branch), or its one output. */
export function outputsOf(node: FlowNode): {
  id: string | undefined;
  label: string;
}[] {
  if (!hasOutput(node)) {
    return [];
  }

  const own = branchesOf(node.data) ?? [{ id: undefined, label: "output" }];

  return hasErrorBranch(node.data) ? [...own, { id: ERROR_BRANCH, label: "error" }] : own;
}

/** The ids of the selected nodes. */
export const selectedIn = (nodes: FlowNode[]) => new Set(nodes.filter((node) => node.selected).map((node) => node.id));

const deselected = (nodes: FlowNode[]) => nodes.map((node) => (node.selected ? { ...node, selected: false } : node));

/**
 * Copies of the given nodes with the connections between them, selected. One copy goes beside the
 * original where nothing overlaps; several keep their arrangement, moved down and to the right.
 */
export function duplicateNodes(
  graph: Graph,
  ids: Set<string>,
): Graph & { added: FlowNode[] } {
  const clip = pasteClip(copyNodes(graph.nodes, graph.edges, ids), 40);
  if (clip.nodes.length === 1) {
    const [copy] = clip.nodes;
    const original = graph.nodes.find((node) => ids.has(node.id))!;

    copy.position = freeSpot(
      {
        x: original.position.x,
        y: original.position.y + 110,
      },
      graph.nodes,
    );
  }

  return {
    nodes: [...deselected(graph.nodes), ...clip.nodes],
    edges: [...graph.edges, ...clip.edges],
    added: clip.nodes,
  };
}

/** Removes the given nodes and every connection to or from them. */
export function deleteNodes(
  graph: Graph,
  ids: Set<string>,
): Graph {
  return {
    nodes: graph.nodes.filter((node) => !ids.has(node.id)),
    edges: graph.edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target)),
  };
}

/** Removes every connection to or from the given nodes, keeping the nodes. */
export function disconnectNodes(
  graph: Graph,
  ids: Set<string>,
): Graph {
  return { nodes: graph.nodes, edges: graph.edges.filter((edge) => !ids.has(edge.source) && !ids.has(edge.target)) };
}

/** How many connections touch the given nodes. */
export const connectionCount = (
  edges: Edge[],
  ids: Set<string>,
) => edges.filter((edge) => ids.has(edge.source) || ids.has(edge.target)).length;

/**
 * Adds a node of `kind` to the right of `from`, connected from one of its outputs (`branch`, the handle
 * id), selected, and moved down until it overlaps nothing.
 */
export function addNodeAfter({
  graph,
  from,
  kind,
  branch,
}: {
  graph: Graph;
  from: FlowNode;
  kind: NodeKind;
  branch?: string;
}): Graph & { added: FlowNode } {
  const position = freeSpot(
    {
      x: from.position.x + COLUMN_GAP,
      y: from.position.y,
    },
    graph.nodes,
  );
  const node = { ...makeNode(kind, position), selected: true };
  const edge: Edge = {
    id: `e-${shortId()}`,
    source: from.id,
    target: node.id,
    ...(branch ? { sourceHandle: branch } : {}),
  };

  return {
    nodes: [...deselected(graph.nodes), node],
    edges: kind === "trigger" ? graph.edges : [...graph.edges, edge],
    added: node,
  };
}

/**
 * Adds a node picked from the palette: after `from` (the selected node), connected to it when it has a
 * single output; otherwise beside it, or at `fallback` (the middle of the view) when nothing is selected.
 * A node with branches (If, Switch, Classify, Approval) isn't connected, since which branch is the user's
 * choice; nor is an Output, which has no output, or a new trigger, which takes no input.
 */
export function addFromPalette({
  graph,
  kind,
  from,
  fallback,
}: {
  graph: Graph;
  kind: NodeKind;
  from?: FlowNode;
  fallback: Point;
}): Graph & { added: FlowNode } {
  if (
    from &&
    hasOutput(from) &&
    !branchesOf(from.data) &&
    kind !== "trigger"
  ) {
    return addNodeAfter({
      graph,
      from,
      kind,
    });
  }

  const preferred = from ? { x: from.position.x + COLUMN_GAP, y: from.position.y } : fallback;

  return addNodeAt(graph, kind, freeSpot(preferred, graph.nodes));
}

/** Adds a node of `kind` at a position on the canvas, selected and unconnected. */
export function addNodeAt(
  graph: Graph,
  kind: NodeKind,
  position: Point,
): Graph & { added: FlowNode } {
  const node = { ...makeNode(kind, position), selected: true };
  return { nodes: [...deselected(graph.nodes), node], edges: graph.edges, added: node };
}

/**
 * Puts a new node of `kind` in the middle of a connection: the connection's source now leads to the new
 * node (from the same output), and the new node leads to the old target.
 */
export function insertOnEdge(
  graph: Graph,
  edgeId: string,
  kind: NodeKind,
): (Graph & { added: FlowNode }) | null {
  const edge = graph.edges.find((edge) => edge.id === edgeId);
  const source = graph.nodes.find((node) => node.id === edge?.source);
  const target = graph.nodes.find((node) => node.id === edge?.target);
  if (
    !edge ||
    !source ||
    !target ||
    kind === "trigger" ||
    kind === "output"
  ) {
    return null;
  }

  const middle = {
    x: (source.position.x + target.position.x) / 2,
    y: (source.position.y + target.position.y) / 2 + 60,
  };
  const node = { ...makeNode(kind, middle), selected: true };

  return {
    nodes: [...deselected(graph.nodes), node],
    edges: [
      ...graph.edges.filter((edge) => edge.id !== edgeId),
      { ...edge, id: `e-${shortId()}`, target: node.id, targetHandle: undefined },
      { id: `e-${shortId()}`, source: node.id, target: target.id, targetHandle: edge.targetHandle },
    ],
    added: node,
  };
}

/** Lines the given nodes up on their left edges, their vertical middles, or their tops. */
export function alignNodes(
  nodes: FlowNode[],
  ids: Set<string>,
  how: Alignment,
): FlowNode[] {
  const chosen = nodes.filter((node) => ids.has(node.id));
  if (chosen.length < 2) {
    return nodes;
  }

  const height = (node: FlowNode) => node.measured?.height ?? node.height ?? 70;
  const targetPosition = () => {
    if (how === "left") {
      return Math.min(...chosen.map((node) => node.position.x));
    }

    if (how === "top") {
      return Math.min(...chosen.map((node) => node.position.y));
    }

    return chosen.reduce((sum, node) => sum + node.position.y + height(node) / 2, 0) / chosen.length;
  };
  const target = targetPosition();

  return nodes.map((node) => {
    if (!ids.has(node.id)) {
      return node;
    }

    if (how === "left") {
      return { ...node, position: { ...node.position, x: target } };
    }

    if (how === "top") {
      return { ...node, position: { ...node.position, y: target } };
    }

    return { ...node, position: { ...node.position, y: target - height(node) / 2 } };
  });
}
