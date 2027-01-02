import type { EditorCommands } from "#lib/client/editor/menu";
import { modelOptions } from "#lib/client/editor/menu/nodes/shared.ts";
import type { CanvasCommandsOptions } from "#lib/client/editor/types.ts";
import {
  NodeClipboard,
  type Alignment,
  type FlowNode,
  type Graph,
} from "#lib/client/nodes";
import {
  defaultModelLabel,
  modelList,
  renaming,
  setReview,
} from "#lib/client/state";
import type {
  FailureChoice,
  NodeKind,
  Point,
  ReviewNote,
  Workflow,
} from "#lib/common/types";
import { tick } from "svelte";

/** The free edge around a workflow brought into view. Svelte Flow takes a plain number as pixels. */
export const FIT_PADDING = "48px";
const FIT_MOVE_MS = 300;
/** How far to zoom in on a single node. */
const NODE_ZOOM = 1.2;

/** Half the size of a node, to put its middle where it's wanted. */
const HALF_NODE = { x: 110, y: 35 };

const count = (nodes: number) => `${nodes} node${nodes === 1 ? "" : "s"}`;

/**
 * What the menus, the keyboard, the palette and the canvas can do to the open workflow's nodes. It also shows
 * the result: the node's settings, or the whole workflow.
 */
export class CanvasCommands implements EditorCommands {
  /** Whether the side panel shows, with the selected node's settings. */
  showPanel = $state(true);
  #workflow: CanvasCommandsOptions["workflow"];
  #flow: CanvasCommandsOptions["flow"];
  #flash: CanvasCommandsOptions["flash"];
  #clipboard = new NodeClipboard();
  readonly generate: () => void;

  constructor({
    workflow,
    flow,
    flash,
    generate,
  }: CanvasCommandsOptions) {
    this.#workflow = workflow;
    this.#flow = flow;
    this.#flash = flash;
    this.generate = generate;
  }

  /** Selects a node (or none) and shows its settings. */
  openSettings(id: string | null) {
    this.#workflow.select(id);
    this.#showSelected();
  }

  /** Shows the side panel when there's one selected node to show the settings of. */
  #showSelected() {
    if (this.#workflow.selected) {
      this.showPanel = true;
    }
  }

  rename(id: string) {
    this.openSettings(id);
    renaming.id = id;
  }

  /** Returns whether there was anything to copy. */
  copy(ids: Set<string>): boolean {
    const copied = this.#clipboard.copy(this.#workflow.nodes, this.#workflow.edges, ids);
    if (copied) {
      this.#flash(`Copied ${count(copied)}`);
    }

    return copied > 0;
  }

  canPaste(): boolean {
    return this.#clipboard.hasClip;
  }

  /** Returns whether there was anything to paste. */
  paste(at?: Point): boolean {
    const pasted = this.#clipboard.paste(at);
    if (!pasted) {
      return false;
    }

    this.#workflow.add(pasted);
    this.#showSelected();
    return true;
  }

  /** Returns whether there was anything to duplicate. */
  duplicate(ids: Set<string>): boolean {
    if (ids.size === 0) {
      return false;
    }

    this.#workflow.duplicate(ids);
    this.#showSelected();
    return true;
  }

  addAt(
    kind: NodeKind,
    at: Point,
  ) {
    this.#workflow.addAt(kind, at);
    this.#showSelected();
  }

  addAfter(
    from: FlowNode,
    kind: NodeKind,
    branch?: string,
  ) {
    this.#workflow.addAfter(from, kind, branch);
    this.#showSelected();
  }

  /** Adds a node picked from the palette: after the selected node, or else in the middle of the window. */
  addFromPalette(kind: NodeKind) {
    const middle = { x: window.innerWidth / 2 - HALF_NODE.x, y: window.innerHeight / 2 - HALF_NODE.y };

    this.#workflow.addFromPalette(kind, this.#flow.screenToFlowPosition(middle));
    this.#showSelected();
  }

  insertOnEdge(
    edgeId: string,
    kind: NodeKind,
  ) {
    this.#workflow.insertOnEdge(edgeId, kind);
    this.#showSelected();
  }

  removeEdge(edgeId: string) {
    this.#workflow.removeEdge(edgeId);
  }

  setFailureChoice(
    id: string,
    choice: FailureChoice,
  ) {
    this.#workflow.setFailureChoice(id, choice);
  }

  disconnect(ids: Set<string>) {
    this.#workflow.disconnect(ids);
  }

  remove(ids: Set<string>) {
    this.#workflow.remove(ids);
  }

  align(
    ids: Set<string>,
    how: Alignment,
  ) {
    this.#workflow.align(ids, how);
  }

  selectAll() {
    this.#workflow.selectAll();
  }

  setModel(
    ids: Set<string>,
    model: string,
  ) {
    this.#workflow.setModel(ids, model);
    this.#flash(`Set the model of ${count(ids.size)}`);
  }

  modelOptions() {
    return modelOptions(modelList.models, defaultModelLabel());
  }

  /** Arranges the nodes left to right. */
  async tidyUp() {
    this.#workflow.tidyUp();
    await tick();
    this.fitView();
  }

  /** Moves the whole workflow into view. */
  fitView() {
    void this.#flow.fitView({
      padding: FIT_PADDING,
      duration: FIT_MOVE_MS,
    });
  }

  /** Selects a node and moves it into view. */
  showNode(id: string) {
    this.openSettings(id);
    void this.#flow.fitView({
      nodes: [{ id }],
      padding: FIT_PADDING,
      duration: FIT_MOVE_MS,
      maxZoom: NODE_ZOOM,
    });
  }

  /** Applies a generated change to the open workflow, as one undo step. */
  async applyGenerated(
    generated: Omit<Workflow, "id">,
    notes: ReviewNote[],
    missingSecrets: string[],
  ) {
    setReview(notes, missingSecrets);
    this.#workflow.meta.name = generated.name;
    this.#workflow.meta.description = generated.description;
    this.#workflow.apply(generated as Graph);
    await tick();
    this.fitView();
    this.#flash("Applied the change. Undo with Ctrl+Z.");
  }
}
