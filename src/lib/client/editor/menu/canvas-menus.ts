import type { Edge } from "@xyflow/svelte";
import { connectionCount, hasInput, outputsOf } from "#lib/client/editor/node-actions.ts";
import type { Alignment } from "#lib/client/editor/types.ts";
import type { MenuEntry } from "#lib/client/editor/menu/types.ts";
import { count, groups, shortcut } from "#lib/client/editor/menu/entries.ts";
import type { FlowNode } from "#lib/client/types.ts";
import { NODE_META, PALETTE } from "#lib/common/constants/node-catalog.ts";
import { hasModel } from "#lib/common/nodes/specs/index.ts";
import type { NodeKind, Point } from "#lib/common/types.ts";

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
  setErrorBranch: (id: string, on: boolean) => void;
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

/** The palette as menu entries, grouped as in the sidebar, leaving out kinds `skip` rejects. */
export function paletteEntries(
  pick: (kind: NodeKind) => void,
  skip: (kind: NodeKind) => boolean = () => false,
) {
  return PALETTE.flatMap((group): MenuEntry[] => {
    const kinds = group.kinds.filter((kind) => !skip(kind));
    if (kinds.length === 0) {
      return [];
    }

    return [
      { type: "heading", label: group.title },
      ...kinds.map((kind): MenuEntry => ({ type: "action", label: NODE_META[kind].title, run: () => pick(kind) })),
    ];
  });
}

/** "Add node after ›": the palette, or for a node with several outputs, one submenu per output. */
function addAfterEntry(
  node: FlowNode,
  commands: EditorCommands,
): MenuEntry[] {
  const outputs = outputsOf(node);
  if (outputs.length === 0) {
    return [];
  }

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
export function nodeMenu({
  node,
  edges,
  commands,
  own = [],
  copyExtras = [],
}: {
  node: FlowNode;
  edges: Edge[];
  commands: EditorCommands;
  own?: MenuEntry[];
  copyExtras?: MenuEntry[];
}): MenuEntry[] {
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

/**
 * "Model ›" for the selected nodes that have a model: picking one sets it on all of them at once. The
 * shared model is marked when they all have the same one.
 */
function selectionModelEntry(
  selected: FlowNode[],
  commands: EditorCommands,
): MenuEntry[] {
  const withModel = selected.filter((node) => hasModel(node.data));
  if (withModel.length === 0) {
    return [];
  }

  const ids = new Set(withModel.map((node) => node.id));
  const models = new Set(withModel.map((node) => String((node.data.config as { model: string }).model).trim()));
  const shared = models.size === 1 ? [...models][0] : "\u0000mixed";
  const options = commands.modelOptions();
  for (const model of models) {
    if (!options.some((option) => option.value === model)) {
      options.push({
        value: model,
        label: model,
      });
    }
  }

  return [
    {
      type: "submenu",
      label: withModel.length === selected.length ? "Model" : `Model (${count(withModel.length, "node")})`,
      entries: [
        { type: "radio", label: "Model", value: shared, options, set: (model) => commands.setModel(ids, model) },
      ],
    },
  ];
}

/** The menu for several selected nodes. */
export function selectionMenu(
  selected: FlowNode[],
  edges: Edge[],
  commands: EditorCommands,
): MenuEntry[] {
  const ids = new Set(selected.map((node) => node.id));
  const nodeCount = count(selected.length, "node");
  const links = connectionCount(edges, ids);

  return groups(
    [
      {
        type: "action",
        label: `Duplicate ${nodeCount}`,
        shortcut: shortcut("Ctrl+D"),
        run: () => commands.duplicate(ids),
      },
      { type: "action", label: `Copy ${nodeCount}`, shortcut: shortcut("Ctrl+C"), run: () => commands.copy(ids) },
    ],
    selectionModelEntry(selected, commands),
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
        label: `Disconnect ${nodeCount}`,
        disabled: links === 0 ? "They have no connections" : false,
        run: () => commands.disconnect(ids),
      },
    ],
    [{ type: "action", label: `Delete ${nodeCount}`, shortcut: "Del", danger: true, run: () => commands.remove(ids) }],
  );
}

/** The menu for a connection. */
export function edgeMenu(
  edge: Edge,
  nodes: FlowNode[],
  commands: EditorCommands,
): MenuEntry[] {
  const target = nodes.find((node) => node.id === edge.target);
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
export function paneMenu(
  at: Point,
  hasNodes: boolean,
  commands: EditorCommands,
): MenuEntry[] {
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
    [{ type: "action", label: "New workflow from a description…", run: () => commands.generate() }],
  );
}
