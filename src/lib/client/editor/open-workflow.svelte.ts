import type { Edge } from "@xyflow/svelte";
import {
  followRenames,
  knownLabels,
  addFromPalette,
  addNodeAfter,
  addNodeAt,
  alignNodes,
  deleteNodes,
  disconnectNodes,
  duplicateNodes,
  insertOnEdge,
  selectedIn,
  type Alignment,
  type Graph,
  type FlowNode,
  type Clip,
  withDefaultSettings,
} from "#lib/client/nodes";
import type { WorkflowMeta } from "#lib/client/types.ts";
import { UndoHistory } from "#lib/client/state";
import { toWorkflow } from "#lib/client/workflow-factory.ts";
import { autoLayout } from "#lib/common/nodes";
import { hasModel } from "#lib/common/nodes/specs";
import type { NodeKind, Point, Workflow, WorkflowNodeData } from "#lib/common/types";

/** What undo and redo go back and forth between: everything the user edits on the canvas. */
interface Editable extends Graph {
  name: string;
  description: string;
  defaultModel: string;
}

/** The parts of a node and of a connection that change what a workflow does. */
const sameNode = (
  first: FlowNode,
  second: FlowNode,
) => first.id === second.id && first.data === second.data;
const sameEdge = (
  first: Edge,
  second: Edge,
) =>
  first.id === second.id &&
  first.source === second.source &&
  first.target === second.target &&
  first.sourceHandle === second.sourceHandle;

/** `next`, or `previous` when all its items are the same, so what depends on it isn't worked out again. */
const keepIfSame = <T>(
  previous: T[],
  next: T[],
  same: (first: T, second: T) => boolean,
) => (previous.length === next.length && next.every((item, i) => same(previous[i], item)) ? previous : next);

/** How long after an edit it becomes an undo step, so a drag or a burst of typing is one step. */
const RECORD_DELAY_MS = 300;

/**
 * The workflow open in the editor: its name and settings, its nodes and connections, which nodes are
 * selected, and its undo history. The selection is each node's own `selected`, which the canvas sets too.
 */
export class OpenWorkflow {
  meta: WorkflowMeta = $state()!;
  nodes = $state.raw<FlowNode[]>([]);
  edges = $state.raw<Edge[]>([]);

  #lastNodes: FlowNode[] = [];
  #lastEdges: Edge[] = [];

  /**
   * The nodes and connections for checks and the like: these stay the same lists while nodes are only
   * dragged or selected, which gives `nodes` a new list at every move of the pointer. So don't read
   * positions or the selection from them.
   */
  readonly contentNodes: FlowNode[] = $derived.by(
    () => (this.#lastNodes = keepIfSame(this.#lastNodes, this.nodes, sameNode)),
  );
  readonly contentEdges: Edge[] = $derived.by(
    () => (this.#lastEdges = keepIfSame(this.#lastEdges, this.edges, sameEdge)),
  );

  readonly selectedIds: Set<string> = $derived(selectedIn(this.nodes));
  /** The selected node, when exactly one is: the one the side panel shows. */
  readonly selected: FlowNode | undefined = $derived(
    this.selectedIds.size === 1 ? this.nodes.find((node) => node.selected) : undefined,
  );

  #history: UndoHistory<Editable>;
  /** Each node's last known name, to tell which nodes were renamed. */
  #lastLabels = knownLabels([]);

  constructor(workflow: Workflow) {
    this.#setContent(workflow);
    this.#history = new UndoHistory(this.#editable());
  }

  /** The workflow as Save stores it. */
  current(): Workflow {
    return toWorkflow($state.snapshot(this.meta) as WorkflowMeta, this.nodes, this.edges);
  }

  /** Makes an effect run again at every edit, without building the workflow as `current` does. */
  trackEdits() {
    void [this.nodes, this.edges, $state.snapshot(this.meta)];
  }

  /** Opens another workflow, with nothing selected and nothing to undo. */
  open(workflow: Workflow) {
    // Forgotten, so the new workflow's nodes aren't taken for renamed ones.
    this.#lastLabels = knownLabels([]);
    this.#setContent(workflow);
    this.#history.reset(this.#editable());
  }

  /** Puts a draft of the open workflow in its place, as one undo step. The webhook stays as it is. */
  applyDraft(draft: Workflow) {
    const { webhook } = this.meta;
    const { webhook: _webhook, ...content } = draft;

    this.#setContent({
      ...content,
      ...(webhook ? { webhook } : {}),
    });
    this.record();
  }

  #setContent({
    nodes,
    edges,
    updatedAt: _updated,
    ...meta
  }: Workflow) {
    this.meta = meta;
    this.nodes = withDefaultSettings(nodes) as FlowNode[];
    this.edges = edges as Edge[];
  }

  find(id: string): FlowNode | undefined {
    return this.nodes.find((node) => node.id === id);
  }

  labelOf(id: string): string {
    return this.find(id)?.data.label ?? id;
  }

  /** Selects one node, or none. */
  select(id: string | null) {
    this.nodes = this.nodes.map((node) => ({ ...node, selected: node.id === id }));
  }

  selectAll() {
    this.nodes = this.nodes.map((node) => ({ ...node, selected: true }));
  }

  selectEdge(id: string) {
    this.edges = this.edges.map((edge) => ({ ...edge, selected: edge.id === id }));
  }

  get #graph(): Graph {
    return { nodes: this.nodes, edges: this.edges };
  }

  /** Replaces the nodes and connections. */
  apply({
    nodes,
    edges,
  }: Graph) {
    this.nodes = nodes;
    this.edges = edges;
  }

  /** Adds a node picked from the palette, after the selected one; see addFromPalette. */
  addFromPalette(
    kind: NodeKind,
    fallback: Point,
  ) {
    this.apply(
      addFromPalette({
        graph: this.#graph,
        kind,
        from: this.selected,
        fallback,
      }),
    );
  }

  addAt(
    kind: NodeKind,
    position: Point,
  ) {
    this.apply(addNodeAt(this.#graph, kind, position));
  }

  addAfter(
    from: FlowNode,
    kind: NodeKind,
    branch?: string,
  ) {
    this.apply(
      addNodeAfter({
        graph: this.#graph,
        from,
        kind,
        branch,
      }),
    );
  }

  /** Puts a new node in the middle of a connection. */
  insertOnEdge(
    edgeId: string,
    kind: NodeKind,
  ) {
    const result = insertOnEdge(this.#graph, edgeId, kind);
    if (result) {
      this.apply(result);
    }
  }

  duplicate(ids: Set<string>) {
    this.apply(duplicateNodes(this.#graph, ids));
  }

  /** Adds pasted nodes and their connections. The pasted nodes come selected, in place of the others. */
  add(clip: Clip) {
    this.apply({
      nodes: [...this.nodes.map((node) => ({ ...node, selected: false })), ...clip.nodes],
      edges: [...this.edges, ...clip.edges],
    });
  }

  remove(ids: Set<string>) {
    this.apply(deleteNodes(this.#graph, ids));
  }

  disconnect(ids: Set<string>) {
    this.apply(disconnectNodes(this.#graph, ids));
  }

  removeEdge(id: string) {
    this.edges = this.edges.filter((edge) => edge.id !== id);
  }

  align(
    ids: Set<string>,
    how: Alignment,
  ) {
    this.nodes = alignNodes(this.nodes, ids, how);
  }

  /** Arranges the nodes left to right. */
  tidyUp() {
    const positions = autoLayout(this.nodes, this.edges);
    this.nodes = this.nodes.map((node) => ({ ...node, position: positions.get(node.id) ?? node.position }));
  }

  updateNodeData(
    id: string,
    data: WorkflowNodeData,
  ) {
    this.nodes = this.nodes.map((node) => (node.id === id ? { ...node, data } : node));
  }

  setErrorBranch(
    id: string,
    on: boolean,
  ) {
    this.nodes = this.nodes.map((node) =>
      node.id === id ? { ...node, data: { ...node.data, errorBranch: on || undefined } as WorkflowNodeData } : node,
    );
  }

  /** Sets the model of the given nodes that have one: one change, so it's one undo step. */
  setModel(
    ids: Set<string>,
    model: string,
  ) {
    this.nodes = this.nodes.map((node) =>
      ids.has(node.id) && hasModel(node.data)
        ? ({ ...node, data: { ...node.data, config: { ...node.data.config, model } } } as FlowNode)
        : node,
    );
  }

  /** Swaps what two of a node's outputs lead to. */
  swapOutputs(
    id: string,
    first: string,
    second: string,
  ) {
    const swap = (handle: string | null | undefined) => {
      if (handle === first) {
        return second;
      }

      if (handle === second) {
        return first;
      }

      return handle;
    };
    this.edges = this.edges.map((edge) =>
      edge.source === id ? { ...edge, sourceHandle: swap(edge.sourceHandle) } : edge,
    );
  }

  /** Updates the {{inputs.<name>}} placeholders that named a node renamed since the last call. */
  followRenames() {
    const next = followRenames(this.nodes, this.edges, this.#lastLabels);

    this.#lastLabels = knownLabels(this.nodes, this.#lastLabels);
    if (next) {
      this.nodes = next;
    }
  }

  get canUndo(): boolean {
    return this.#history.canUndo;
  }

  get canRedo(): boolean {
    return this.#history.canRedo;
  }

  /** Makes the current state an undo step, unless nothing changed. */
  record() {
    this.#history.record(this.#editable());
  }

  /** Records the current state after a short pause. Returns what cancels it, for use as an effect. */
  recordSoon(): () => void {
    this.trackEdits();
    const timer = setTimeout(() => this.record(), RECORD_DELAY_MS);

    return () => clearTimeout(timer);
  }

  undo() {
    // An edit still waiting to be recorded is recorded now, so this undoes it rather than the edit before.
    this.record();
    this.#restore(this.#history.undo());
  }

  redo() {
    this.#restore(this.#history.redo());
  }

  #editable(): Editable {
    const { name, description, defaultModel = "", nodes, edges } = this.current();
    return { name, description, defaultModel, nodes: nodes as FlowNode[], edges: edges as Edge[] };
  }

  /** Goes back to a recorded state. What was selected stays selected; the history doesn't hold that. */
  #restore(state: Editable | undefined) {
    if (!state) {
      return;
    }

    const selected = this.selectedIds;

    this.meta.name = state.name;
    this.meta.description = state.description;
    this.meta.defaultModel = state.defaultModel;
    this.nodes = state.nodes.map((node) => (selected.has(node.id) ? { ...node, selected: true } : node));
    this.edges = state.edges;
  }
}
