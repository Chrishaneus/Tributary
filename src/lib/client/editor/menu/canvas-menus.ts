import type { Edge } from "@xyflow/svelte";
import { connectionCount, hasInput, outputsOf, type Alignment } from "#lib/client/editor/node-actions.ts";
import { count, groups, shortcut, type MenuEntry } from "#lib/client/editor/menu/types.ts";
import type { FlowNode } from "#lib/client/flow.ts";
import { NODE_META, PALETTE } from "#lib/common/node-catalog.ts";
import type { NodeKind } from "#lib/common/types.ts";

/** What the canvas menus can ask the editor to do. Each call is one undo step. */
export interface EditorCommands {
  openSettings: (id: string) => void;
  rename: (id: string) => void;
  duplicate: (ids: Set<string>) => void;
  copy: (ids: Set<string>) => void;
  /** Pastes at a point on the canvas, or at the usual offset. */
  paste: (at?: { x: number; y: number }) => void;
  canPaste: () => boolean;
  addAfter: (from: FlowNode, kind: NodeKind, branch?: string) => void;
  addAt: (kind: NodeKind, at: { x: number; y: number }) => void;
  setErrorBranch: (id: string, on: boolean) => void;
  disconnect: (ids: Set<string>) => void;
  remove: (ids: Set<string>) => void;
  align: (ids: Set<string>, how: Alignment) => void;
  tidyUp: () => void;
  fitView: () => void;
  selectAll: () => void;
  insertOnEdge: (edgeId: string, kind: NodeKind) => void;
  removeEdge: (edgeId: string) => void;
}

/** The palette as menu entries, grouped as in the sidebar, leaving out kinds `skip` rejects. */
export function paletteEntries(pick: (kind: NodeKind) => void, skip: (kind: NodeKind) => boolean = () => false) {
  return PALETTE.flatMap((group): MenuEntry[] => {
    const kinds = group.kinds.filter((kind) => !skip(kind));
    if (kinds.length === 0) return [];
    return [
      { type: "heading", label: group.title },
      ...kinds.map((kind): MenuEntry => ({ type: "action", label: NODE_META[kind].title, run: () => pick(kind) })),
    ];
  });
}

/** "Add node after ›": the palette, or for a node with several outputs, one submenu per output. */
function addAfterEntry(node: FlowNode, commands: EditorCommands): MenuEntry[] {
  const outputs = outputsOf(node);
  if (outputs.length === 0) return [];
  const notTrigger = (kind: NodeKind) => kind === "trigger";
  if (outputs.length === 1) {
    const branch = outputs[0].id;
    return [
      {
        type: "submenu",
        label: "Add node after",
        entries: paletteEntries((kind) => commands.addAfter(node, kind, branch), notTrigger),
      },
    ];
  }
  return [
    {
      type: "submenu",
      label: "Add node after",
      entries: outputs.map((output): MenuEntry => ({
        type: "submenu",
        label: `From "${output.label}"`,
        entries: paletteEntries((kind) => commands.addAfter(node, kind, output.id), notTrigger),
      })),
    },
  ];
}

/**
 * The menu for one node: its settings and name, the node's own items (`own`, under its type's name),
 * copying (with `copyExtras`, such as its last output), connections, and Delete at the bottom.
 */
export function nodeMenu(
  node: FlowNode,
  edges: Edge[],
  commands: EditorCommands,
  own: MenuEntry[] = [],
  copyExtras: MenuEntry[] = [],
): MenuEntry[] {
  const ids = new Set([node.id]);
  const links = connectionCount(edges, ids);
  const errorBranch: MenuEntry[] =
    node.data.kind === "trigger" || node.data.kind === "output"
      ? []
      : [
          {
            type: "checkbox",
            label: "Error branch",
            checked: node.data.errorBranch === true,
            toggle: (on) => commands.setErrorBranch(node.id, on),
          },
        ];
  return groups(
    [
      { type: "action", label: "Open settings", run: () => commands.openSettings(node.id) },
      { type: "action", label: "Rename", shortcut: "F2", run: () => commands.rename(node.id) },
    ],
    own.length ? [{ type: "heading", label: NODE_META[node.data.kind].title }, ...own] : [],
    [
      { type: "action", label: "Duplicate", shortcut: shortcut("Ctrl+D"), run: () => commands.duplicate(ids) },
      { type: "action", label: "Copy", shortcut: shortcut("Ctrl+C"), run: () => commands.copy(ids) },
      {
        type: "action",
        label: "Paste",
        shortcut: shortcut("Ctrl+V"),
        disabled: commands.canPaste() ? false : "Nothing copied yet",
        run: () => commands.paste(),
      },
      ...copyExtras,
    ],
    [
      ...addAfterEntry(node, commands),
      ...errorBranch,
      {
        type: "action",
        label: "Disconnect",
        disabled: links === 0 ? "It has no connections" : false,
        run: () => commands.disconnect(ids),
      },
    ],
    [{ type: "action", label: "Delete", shortcut: "Del", danger: true, run: () => commands.remove(ids) }],
  );
}

/** The menu for several selected nodes. */
export function selectionMenu(selected: FlowNode[], edges: Edge[], commands: EditorCommands): MenuEntry[] {
  const ids = new Set(selected.map((n) => n.id));
  const n = count(selected.length, "node");
  const links = connectionCount(edges, ids);
  return groups(
    [
      { type: "action", label: `Duplicate ${n}`, shortcut: shortcut("Ctrl+D"), run: () => commands.duplicate(ids) },
      { type: "action", label: `Copy ${n}`, shortcut: shortcut("Ctrl+C"), run: () => commands.copy(ids) },
    ],
    [
      {
        type: "submenu",
        label: "Align",
        entries: [
          { type: "action", label: "Left edges", run: () => commands.align(ids, "left") },
          { type: "action", label: "Middles", run: () => commands.align(ids, "middle") },
          { type: "action", label: "Tops", run: () => commands.align(ids, "top") },
        ],
      },
      {
        type: "action",
        label: `Disconnect ${n}`,
        disabled: links === 0 ? "They have no connections" : false,
        run: () => commands.disconnect(ids),
      },
    ],
    [{ type: "action", label: `Delete ${n}`, shortcut: "Del", danger: true, run: () => commands.remove(ids) }],
  );
}

/** The menu for a connection. */
export function edgeMenu(edge: Edge, nodes: FlowNode[], commands: EditorCommands): MenuEntry[] {
  const target = nodes.find((n) => n.id === edge.target);
  const insertable = target ? hasInput(target) : false;
  return groups(
    insertable
      ? [
          {
            type: "submenu",
            label: "Insert node",
            entries: paletteEntries(
              (kind) => commands.insertOnEdge(edge.id, kind),
              (kind) => kind === "trigger" || kind === "output",
            ),
          },
        ]
      : [],
    [
      {
        type: "action",
        label: "Delete connection",
        shortcut: "Del",
        danger: true,
        run: () => commands.removeEdge(edge.id),
      },
    ],
  );
}

/** The menu for empty canvas; `at` is the clicked point in canvas coordinates. */
export function paneMenu(at: { x: number; y: number }, hasNodes: boolean, commands: EditorCommands): MenuEntry[] {
  return groups(
    [
      { type: "submenu", label: "Add node here", entries: paletteEntries((kind) => commands.addAt(kind, at)) },
      {
        type: "action",
        label: "Paste here",
        shortcut: shortcut("Ctrl+V"),
        disabled: commands.canPaste() ? false : "Nothing copied yet",
        run: () => commands.paste(at),
      },
    ],
    [
      {
        type: "action",
        label: "Select all",
        shortcut: shortcut("Ctrl+A"),
        disabled: hasNodes ? false : "There are no nodes",
        run: () => commands.selectAll(),
      },
      { type: "action", label: "Tidy up", run: () => commands.tidyUp() },
      { type: "action", label: "Fit view", run: () => commands.fitView() },
    ],
  );
}
