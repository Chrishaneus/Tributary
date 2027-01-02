import type { Edge } from "@xyflow/svelte";
import {
  draftMenu,
  edgeMenu,
  groups,
  nodeMenu,
  paneMenu,
  runMenu,
  selectionMenu,
  workflowMenu,
  type ListCommands,
  type MenuEntry,
  type OpenMenu,
} from "#lib/client/editor/menu";
import { commonEntries, ownEntries } from "#lib/client/editor/menu/nodes";
import { nodeMenuContext } from "#lib/client/editor/node-menu-context.ts";
import type {
  Draft,
  EditorMenusOptions,
  MenuRequest,
} from "#lib/client/editor/types.ts";
import type { FlowNode } from "#lib/client/nodes";
import type {
  Point,
  RunSummary,
  Workflow,
} from "#lib/common/types";

/** How far from an element's left edge its menu opens. */
const MENU_INDENT = 8;

/** Under the element, or in the middle of the window without one. */
function positionUnder(element?: Element | null): Point {
  const box = element?.getBoundingClientRect();
  return {
    x: box ? box.left + MENU_INDENT : window.innerWidth / 2,
    y: box ? box.bottom : window.innerHeight / 2,
  };
}

/** What the menus in the sidebar's workflow list and in History can do. */
const listCommandsFor = ({
  documents,
  runs,
  message,
}: EditorMenusOptions): ListCommands => ({
  openWorkflow: (target) => documents.open(target),
  duplicateWorkflow: (target) => documents.duplicate(target),
  exportWorkflow: (target) => documents.export(target),
  deleteWorkflow: (target) => documents.remove(target),
  openDraft: (draft) => documents.restoreDraft(draft),
  discardDraft: (draft) => documents.discardDraft(draft),
  showRun: (runId) => runs.show(runId),
  rerun: (runId) => runs.rerun(runId),
  copyRunInput: async (runId) => message.copyText(await runs.inputOf(runId), "the run's input"),
  copyText: message.copyText,
  running: () => runs.session.running,
});

/** The editor's right-click menus: builds each for what was clicked, and holds the one that's open. */
export class EditorMenus {
  open = $state<OpenMenu | null>(null);
  #editor: EditorMenusOptions;
  #listCommands: ListCommands;

  /** The selected node's own items and the common ones, for the "⋯" menu in its settings. */
  readonly selectedEntries: MenuEntry[] = $derived.by(() => {
    const { selected } = this.#editor.workflow;
    if (!selected) {
      return [];
    }

    const context = nodeMenuContext(selected, this.#editor);

    return groups(ownEntries(context), commonEntries(context));
  });

  constructor(editor: EditorMenusOptions) {
    this.#editor = editor;
    this.#listCommands = listCommandsFor(editor);
  }

  /**
   * Opens a menu at the pointer. A menu opened from the keyboard has no pointer position, so it opens
   * below the element it's for.
   */
  #show({
    event,
    element,
    label,
    entries,
  }: MenuRequest) {
    event?.preventDefault();
    const fromPointer = event && (event.x !== 0 || event.y !== 0);
    const { x, y } = fromPointer ? event : positionUnder(element);

    this.open = { x, y, label, entries };
  }

  /** The menu of a node, or of the selection when the node is one of several selected. */
  showForNode(
    event: MouseEvent | null,
    node: FlowNode,
  ) {
    // Right-click inside the rename field keeps the browser's menu (spelling, paste).
    if ((event?.target as Element | null)?.closest?.("input, textarea")) {
      return;
    }

    const { workflow, commands } = this.#editor;
    const element = document.querySelector(`.svelte-flow__node[data-id="${CSS.escape(node.id)}"]`);
    const selected = workflow.nodes.filter((node) => node.selected);
    // Right-clicking inside a selection of several keeps it; anywhere else selects just that node.
    if (node.selected && selected.length > 1) {
      this.showForSelection(event, selected, element);
      return;
    }

    commands.openSettings(node.id);
    const current = workflow.find(node.id) ?? node;
    const context = nodeMenuContext(current, this.#editor);

    this.#show({
      event,
      element,
      label: `${current.data.label} menu`,
      entries: nodeMenu({
        node: current,
        edges: workflow.edges,
        commands,
        own: ownEntries(context),
        copyExtras: commonEntries(context),
      }),
    });
  }

  /** The Menu key or Shift+F10: the menu for the selected nodes. Returns whether any are selected. */
  showFromKeyboard(): boolean {
    const node = this.#editor.workflow.nodes.find((node) => node.selected);
    if (!node) {
      return false;
    }

    this.showForNode(null, node);
    return true;
  }

  showForSelection(
    event: MouseEvent | null,
    selected: FlowNode[],
    element?: Element | null,
  ) {
    const { workflow, commands } = this.#editor;

    this.#show({
      event,
      element,
      label: "Selection menu",
      entries: selectionMenu(selected, workflow.edges, commands),
    });
  }

  showForEdge(
    event: MouseEvent,
    edge: Edge,
  ) {
    const { workflow, commands } = this.#editor;

    workflow.selectEdge(edge.id);
    this.#show({
      event,
      label: "Connection menu",
      entries: edgeMenu(edge, workflow.nodes, commands),
    });
  }

  /** The menu of the empty canvas; `at` is the clicked point on it. */
  showForCanvas(
    event: MouseEvent,
    at: Point,
  ) {
    const { workflow, commands } = this.#editor;

    this.#show({
      event,
      label: "Canvas menu",
      entries: paneMenu(at, workflow.nodes.length > 0, commands),
    });
  }

  /** The menu of a saved workflow in the sidebar. */
  showForWorkflow(
    event: MouseEvent,
    target: Workflow,
  ) {
    const { workflow, documents } = this.#editor;
    const state = {
      isOpen: target.id === workflow.meta.id,
      hasDraft: documents.drafts.others.some((draft) => draft.workflow.id === target.id),
    };

    this.#showForItem(event, `${target.name} menu`, workflowMenu(target, state, this.#listCommands));
  }

  /** The menu of a draft in the sidebar. */
  showForDraft(
    event: MouseEvent,
    draft: Draft,
  ) {
    this.#showForItem(event, `${draft.workflow.name} draft menu`, draftMenu(draft, this.#listCommands));
  }

  /** The menu of a run in History. */
  showForRun(
    event: MouseEvent,
    run: RunSummary,
  ) {
    this.#showForItem(event, "Run menu", runMenu(run, this.#listCommands));
  }

  /** Opens a list item's menu at the pointer, or under the item when it's opened from the keyboard. */
  #showForItem(
    event: MouseEvent,
    label: string,
    entries: MenuEntry[],
  ) {
    this.#show({
      event,
      element: event.currentTarget as Element | null,
      label,
      entries,
    });
  }
}
