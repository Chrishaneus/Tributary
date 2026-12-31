import type { Workflow } from "#lib/common/types.ts";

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
