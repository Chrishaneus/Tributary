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
  return (event) => {
    // Already used, such as an Escape that closed a menu or a dialog.
    if (event.defaultPrevented) return;

    const mod = event.ctrlKey || event.metaKey;
    const key = event.key.toLowerCase();
    const handled = (done = true) => {
      if (done) event.preventDefault();
    };

    if (mod && key === "s") return (handled(), actions.save());
    if (mod && event.key === "Enter") return (handled(), actions.run());

    const target = event.target as HTMLElement | null;
    if (target?.closest?.("input, textarea, select, [contenteditable]")) return;

    if (event.key === "Escape") return actions.deselect();
    if (mod && key === "z") return (handled(), event.shiftKey ? actions.redo() : actions.undo());
    if (mod && key === "y") return (handled(), actions.redo());
    if (mod && key === "c") return handled(actions.copy());
    if (mod && key === "v") return handled(actions.paste());
    if (mod && key === "d") return handled(actions.duplicate());
    if (mod && key === "a") return (handled(), actions.selectAll());
    if (!mod && event.key === "F2") return handled(actions.rename());
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) return handled(actions.openMenu());
  };
}
