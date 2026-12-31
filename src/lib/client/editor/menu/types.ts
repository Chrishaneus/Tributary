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
