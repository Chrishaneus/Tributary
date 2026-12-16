/** What the editor does for each shortcut. `copy` and `paste` return false when there was nothing to do. */
export interface ShortcutActions {
  save: () => void;
  run: () => void;
  undo: () => void;
  redo: () => void;
  copy: () => boolean;
  paste: () => boolean;
  deselect: () => void;
}

/**
 * Turns key presses into editor actions. Save (Ctrl+S) and run (Ctrl+Enter) work everywhere; the
 * others are left to text fields while one has focus, so fields keep their own undo, copy and paste.
 * Cmd works in place of Ctrl.
 */
export function shortcutHandler(actions: ShortcutActions): (e: KeyboardEvent) => void {
  return (e) => {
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
  };
}
