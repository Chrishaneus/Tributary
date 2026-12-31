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

/**
 * Turns key presses into editor actions. Save (Ctrl+S) and run (Ctrl+Enter) work everywhere; the
 * others are left to text fields while one has focus, so fields keep their own undo, copy and paste.
 * Cmd works in place of Ctrl.
 */
export function shortcutHandler(actions: ShortcutActions): (e: KeyboardEvent) => void {
  return (e) => {
    // Already used, such as an Escape that closed a menu or a dialog.
    if (e.defaultPrevented) return;

    const mod = e.ctrlKey || e.metaKey;
    const key = e.key.toLowerCase();
    const handled = (done = true) => {
      if (done) e.preventDefault();
    };

    if (mod && key === "s") return (handled(), actions.save());
    if (mod && e.key === "Enter") return (handled(), actions.run());

    const target = e.target as HTMLElement | null;
    if (target?.closest?.("input, textarea, select, [contenteditable]")) return;

    if (e.key === "Escape") return actions.deselect();
    if (mod && key === "z") return (handled(), e.shiftKey ? actions.redo() : actions.undo());
    if (mod && key === "y") return (handled(), actions.redo());
    if (mod && key === "c") return handled(actions.copy());
    if (mod && key === "v") return handled(actions.paste());
    if (mod && key === "d") return handled(actions.duplicate());
    if (mod && key === "a") return (handled(), actions.selectAll());
    if (!mod && e.key === "F2") return handled(actions.rename());
    if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) return handled(actions.openMenu());
  };
}
