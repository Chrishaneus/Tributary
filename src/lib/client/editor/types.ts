import type { CanvasCommands } from "#lib/client/editor/canvas-commands.svelte.ts";
import type { Documents } from "#lib/client/editor/documents.svelte.ts";
import type { DraftStore } from "#lib/client/editor/drafts.ts";
import type { MenuEntry } from "#lib/client/editor/menu";
import type { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
import type { StatusMessage } from "#lib/client/editor/status-message.svelte.ts";
import type { WorkflowRuns } from "#lib/client/editor/workflow-runs.svelte.ts";
import type { Graph } from "#lib/client/nodes";
import type { Issue, Workflow } from "#lib/common/types";
import type { useSvelteFlow } from "@xyflow/svelte";

export type MessageKind = "info" | "error";

/** Shows a short message. An error stays until it's dismissed. */
export type Flash = (text: string, kind?: MessageKind) => void;

/**
 * Unsaved drafts: a copy of the open workflow kept in the browser's localStorage while it has unsaved
 * changes, so reloading the page, a crash or restarting the server doesn't lose the work. A draft holds
 * what Save would store, without the webhook token.
 */
export interface Draft {
  workflow: Workflow;
  /** When the draft was written, in milliseconds since the epoch. */
  savedAt: number;
  /** The saved copy's updatedAt when the draft's changes started; absent for a workflow never saved. */
  baseUpdatedAt?: string;
}

/**
 * What the editor does for each shortcut. Actions that return false had nothing to do, so the key keeps
 * its usual meaning in the browser.
 */
export interface ShortcutActions {
  save: () => void;
  run: () => void;
  undo: () => void;
  redo: () => void;
  copy: () => boolean;
  paste: () => boolean;
  duplicate: () => boolean;
  selectAll: () => void;
  rename: () => boolean;
  /** Opens the right-click menu for the selected nodes. */
  openMenu: () => boolean;
  deselect: () => void;
}

/** What the generator dialog does: make a workflow, change the open one, or explain it. */
export type GeneratorMode = "new" | "change" | "explain";

export interface DocumentsOptions {
  workflow: OpenWorkflow;
  /** The saved workflows the page was loaded with. */
  saved: Workflow[];
  draftStore: DraftStore;
  flash: Flash;
  /** Called when another workflow opens, to clear what belonged to the one before. */
  onopen: () => void;
  /** Brings the whole workflow into view. */
  fitView: () => void;
}

export interface WorkflowRunsOptions {
  workflow: OpenWorkflow;
  /** The problems the checks found in the workflow. */
  issues: () => Issue[];
  flash: Flash;
}

export interface CanvasCommandsOptions {
  workflow: OpenWorkflow;
  /** The canvas: what it shows, and where a point on the screen is on it. */
  flow: Pick<ReturnType<typeof useSvelteFlow>, "fitView" | "screenToFlowPosition">;
  flash: Flash;
  /** Opens the workflow generator for a new workflow. */
  generate: () => void;
}

/** The parts of the editor that its menus show and change. */
export interface EditorMenusOptions {
  workflow: OpenWorkflow;
  documents: Documents;
  commands: CanvasCommands;
  runs: WorkflowRuns;
  message: StatusMessage;
}

/** A menu to open: at the pointer, or under `element` when it's opened from the keyboard. */
export interface MenuRequest {
  event: MouseEvent | null;
  element?: Element | null;
  label: string;
  entries: MenuEntry[];
}

export interface DraftKeeperOptions {
  store: DraftStore;
  workflow: OpenWorkflow;
  /** Whether the open workflow has unsaved changes. */
  dirty: () => boolean;
  /** The saved workflows. */
  saved: () => Workflow[];
}

/** What undo and redo go back and forth between: everything the user edits on the canvas. */
export interface EditableWorkflow extends Graph {
  name: string;
  description: string;
  defaultModel: string;
}

export type WorkflowMeta = Omit<Workflow, "nodes" | "edges" | "updatedAt">;
