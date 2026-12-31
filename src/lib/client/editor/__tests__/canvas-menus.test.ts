import { describe, expect, it, vi } from "vitest";
import { selectionMenu, type EditorCommands } from "#lib/client/editor/menu/canvas-menus.ts";
import type { MenuEntry, RadioEntry, SubmenuEntry } from "#lib/client/editor/menu/types.ts";
import type { FlowNode } from "#lib/client/nodes/types.ts";
import { makeNode } from "#lib/client/nodes/node-factory.ts";
import type { NodeKind } from "#lib/common/types.ts";

const node = (
  kind: NodeKind,
  id: string,
  model?: string,
): FlowNode => {
  const node = {
    ...makeNode(kind, {
      x: 0,
      y: 0,
    }),
    id,
  };
  if (model !== undefined) {
    node.data = { ...node.data, config: { ...node.data.config, model } } as FlowNode["data"];
  }

  return node;
};

function commands() {
  return {
    setModel: vi.fn(),
    modelOptions: () => [
      { value: "", label: "Workflow default (Claude Opus 5.5)" },
      { value: "claude-opus-5-5", label: "Claude Opus 5.5" },
      { value: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
    ],
  } as unknown as EditorCommands & { setModel: ReturnType<typeof vi.fn> };
}

const modelMenu = (entries: MenuEntry[]) =>
  entries.find((entry): entry is SubmenuEntry => entry.type === "submenu" && entry.label.startsWith("Model"));
const radio = (menu: SubmenuEntry | undefined) => menu?.entries[0] as RadioEntry;

describe("the selection's Model submenu", () => {
  it("sets the model of every node that has one, in one go", () => {
    const editorCommands = commands();
    const selected = [node("claude", "a", ""), node("agent", "b", ""), node("classify", "c", ""), node("http", "d")];
    const menu = modelMenu(selectionMenu(selected, [], editorCommands));

    expect(menu?.label).toBe("Model (3 nodes)");

    // They all follow the workflow default, so that's marked.
    expect(radio(menu).value).toBe("");
    radio(menu).set("claude-haiku-5-5");
    expect(editorCommands.setModel).toHaveBeenCalledTimes(1);
    expect(editorCommands.setModel).toHaveBeenCalledWith(new Set(["a", "b", "c"]), "claude-haiku-5-5");
  });

  it("marks nothing when the models differ, and lists models that aren't on offer", () => {
    const selected = [node("claude", "a", "claude-opus-5-5"), node("claude", "b", "claude-old-1")];
    const menu = modelMenu(selectionMenu(selected, [], commands()));

    expect(menu?.label).toBe("Model");
    expect(radio(menu).options.some((option) => option.value === radio(menu).value)).toBe(false);
    expect(radio(menu).options.map((option) => option.value)).toContain("claude-old-1");
  });

  it("isn't there when no selected node has a model", () => {
    expect(modelMenu(selectionMenu([node("http", "a"), node("wait", "b")], [], commands()))).toBeUndefined();
  });
});
