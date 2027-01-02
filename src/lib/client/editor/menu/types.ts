import type { Draft } from "#lib/client/editor/types.ts";
import type { FlowNode, Alignment } from "#lib/client/nodes";
import type {
  FailureChoice,
  NodeConfigMap,
  NodeKind,
  Workflow,
  Point,
} from "#lib/common/types";

/*
 * The canvas menus as data. Menus are built as a list of entries for what was right-clicked, then drawn
 * by one component, so the editor's own items and each node kind's items work the same way.
 */

interface EntryBase {
  label: string;
  /** Greys the entry out; the text says why, in its tooltip. */
  disabled?: string | false;
}

export interface ActionEntry extends EntryBase {
  type: "action";
  /** Shown on the right, such as "Ctrl+D". */
  shortcut?: string;
  /** Shown in red, for entries that remove something. */
  danger?: boolean;
  /** May be async; a thrown error is shown as a flash message. */
  run: () => void | Promise<void>;
}

export interface SubmenuEntry extends EntryBase {
  type: "submenu";
  entries: MenuEntry[];
}

export interface CheckboxEntry extends EntryBase {
  type: "checkbox";
  checked: boolean;
  toggle: (checked: boolean) => void;
}

export interface RadioEntry extends EntryBase {
  type: "radio";
  value: string;
  options: {
    value: string;
    label: string;
  }[];
  set: (value: string) => void;
}

export interface SeparatorEntry {
  type: "separator";
}

/** A small title above the entries that follow it, such as the node type's name. */
export interface HeadingEntry {
  type: "heading";
  label: string;
}

export type MenuEntry = ActionEntry | SubmenuEntry | CheckboxEntry | RadioEntry | SeparatorEntry | HeadingEntry;

/** A menu to show at a point on the screen. */
export interface OpenMenu {
  x: number;
  y: number;
  entries: MenuEntry[];
  /** What the menu is for, for screen readers and tests. */
  label: string;
}

/** What the canvas menus can ask the editor to do. Each call is one undo step. */
export interface EditorCommands {
  openSettings: (id: string) => void;
  rename: (id: string) => void;
  duplicate: (ids: Set<string>) => void;
  copy: (ids: Set<string>) => void;
  /** Pastes at a point on the canvas, or at the usual offset. */
  paste: (at?: Point) => void;
  canPaste: () => boolean;
  addAfter: (from: FlowNode, kind: NodeKind, branch?: string) => void;
  addAt: (kind: NodeKind, at: Point) => void;
  setFailureChoice: (id: string, choice: FailureChoice) => void;
  disconnect: (ids: Set<string>) => void;
  remove: (ids: Set<string>) => void;
  align: (ids: Set<string>, how: Alignment) => void;
  tidyUp: () => void;
  /** Opens the workflow generator for a new workflow. */
  generate: () => void;
  fitView: () => void;
  selectAll: () => void;
  insertOnEdge: (edgeId: string, kind: NodeKind) => void;
  removeEdge: (edgeId: string) => void;
  /** Sets the model of every Claude, Classify and Agent node among `ids` ("" for the workflow default). */
  setModel: (ids: Set<string>, model: string) => void;
  /** The model choices to offer, the workflow default first. */
  modelOptions: () => {
    value: string;
    label: string;
  }[];
}

/** What the list menus can ask the editor to do. */
export interface ListCommands {
  openWorkflow: (workflow: Workflow) => void;
  /** Opens a copy of a saved workflow as a new, unsaved one. */
  duplicateWorkflow: (workflow: Workflow) => void;
  exportWorkflow: (workflow: Workflow) => void;
  deleteWorkflow: (workflow: Workflow) => void;
  openDraft: (draft: Draft) => void;
  discardDraft: (draft: Draft) => void;
  showRun: (runId: string) => void;
  /** Runs the open workflow again with a past run's input. */
  rerun: (runId: string) => void;
  /** Copies the input a past run started with. */
  copyRunInput: (runId: string) => void;
  copyText: (text: string, what: string) => void;
  /** Whether a run is going, which rules out starting another. */
  running: () => boolean;
}

/**
 * What a node kind's menu items can see and do. Items change the workflow only through these calls, so
 * each change is one undo step that marks unsaved changes, and items can be tested with a fake context.
 */
export interface NodeMenuContext<K extends NodeKind = NodeKind> {
  node: FlowNode;
  /** The node's settings, typed for its kind. */
  config: NodeConfigMap[K];
  updateConfig: (patch: Partial<NodeConfigMap[K]>) => void;
  /** Swaps the connections leaving two of the node's outputs (handle ids). */
  swapOutputs: (first: string, second: string) => void;
  /**
   * Shows the node's settings. With a field (its id suffix, such as "code"), that field gets the focus,
   * with the cursor at the end of its text.
   */
  openSettings: (field?: string) => void;
  /** Copies text; `what` names it in the message ("Copied the curl command"). */
  copyText: (text: string, what: string) => Promise<void>;
  /** Opens a web address in the browser (a new tab, or the default browser in the desktop app). */
  openUrl: (url: string) => void;
  flash: (text: string) => void;
  /** Asks the user a yes-or-no question before something that can't be taken back. */
  confirm: (question: string) => boolean;
  /** Sends a fixed test message with the node's settings (messaging nodes); resolves to what was done. */
  sendTestMessage: () => Promise<string>;
  /** Runs the workflow, as the Run button does. */
  run: () => void;
  /** Opens a saved workflow (asking first if there are unsaved changes). */
  openWorkflow: (id: string) => void;
  /** The node's output from the last run shown on the canvas. */
  lastOutput?: string;
  models: {
    id: string;
    label: string;
  }[];
  /** The label of the empty model choice, such as "Workflow default (Claude Opus 5.5)". */
  defaultModelLabel: string;
  savedWorkflows: {
    id: string;
    name: string;
  }[];
}

/** The parts of the context that don't depend on the node's kind, for helpers any kind can use. */
export type MenuTools = Omit<NodeMenuContext, "config" | "updateConfig">;

/** One node kind's own menu items. */
export type NodeMenuItems<K extends NodeKind> = (context: NodeMenuContext<K>) => MenuEntry[];
