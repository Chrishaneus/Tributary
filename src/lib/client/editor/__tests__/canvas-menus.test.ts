import {
  selectionMenu,
  type EditorCommands,
  type MenuEntry,
  type RadioEntry,
  type SubmenuEntry,
} from "#lib/client/editor/menu";
import { flowNode } from "#lib/testing/editor-builders.ts";
import {
  describe,
  expect,
  it,
  vi,
} from "vitest";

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
    const selected = [
      flowNode("a", "claude", { config: { model: "" } }),
      flowNode("b", "agent", { config: { model: "" } }),
      flowNode("c", "classify", { config: { model: "" } }),
      flowNode("d", "http"),
    ];
    const menu = modelMenu(selectionMenu(selected, [], editorCommands));

    expect(menu?.label).toBe("Model (3 nodes)");

    // They all follow the workflow default, so that's marked.
    expect(radio(menu).value).toBe("");
    radio(menu).set("claude-haiku-5-5");
    expect(editorCommands.setModel).toHaveBeenCalledTimes(1);
    expect(editorCommands.setModel).toHaveBeenCalledWith(new Set(["a", "b", "c"]), "claude-haiku-5-5");
  });

  it("marks nothing when the models differ, and lists models that aren't on offer", () => {
    const selected = [
      flowNode("a", "claude", { config: { model: "claude-opus-5-5" } }),
      flowNode("b", "claude", { config: { model: "claude-old-1" } }),
    ];
    const menu = modelMenu(selectionMenu(selected, [], commands()));

    expect(menu?.label).toBe("Model");
    expect(radio(menu).options.some((option) => option.value === radio(menu).value)).toBe(false);
    expect(radio(menu).options.map((option) => option.value)).toContain("claude-old-1");
  });

  it("isn't there when no selected node has a model", () => {
    expect(modelMenu(selectionMenu([flowNode("a", "http"), flowNode("b", "wait")], [], commands()))).toBeUndefined();
  });
});
