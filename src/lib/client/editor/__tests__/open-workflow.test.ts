import { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
import { starterWorkflow } from "#lib/client/editor/workflow-factory.ts";
import { NodeClipboard, makeNode } from "#lib/client/nodes";
import type {
  Workflow,
  WorkflowNode,
  WorkflowNodeData,
} from "#lib/common/types";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

/** The starter workflow (trigger → Claude → output), and the ids of its nodes. */
function setup() {
  const source = starterWorkflow();
  const workflow = new OpenWorkflow(source);
  const [trigger, claude, output] = source.nodes.map((node) => node.id);

  return { source, workflow, trigger, claude, output };
}

const rename = (
  workflow: OpenWorkflow,
  id: string,
  label: string,
) => workflow.updateNodeData(id, { ...workflow.find(id)!.data, label } as WorkflowNodeData);

describe("OpenWorkflow", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("keeps the content lists the same while nodes are only moved or selected", () => {
    const { workflow, claude } = setup();
    const { contentNodes, contentEdges } = workflow;

    workflow.select(claude);
    workflow.nodes = workflow.nodes.map((node) => ({ ...node, position: { x: 5, y: 5 } }));
    workflow.selectEdge(workflow.edges[0].id);
    expect(workflow.contentNodes).toBe(contentNodes);
    expect(workflow.contentEdges).toBe(contentEdges);

    rename(workflow, claude, "Renamed");
    expect(workflow.contentNodes.map((node) => node.data.label)).toContain("Renamed");
    expect(workflow.contentEdges).toBe(contentEdges);

    workflow.removeEdge(workflow.edges[0].id);
    expect(workflow.contentEdges).toHaveLength(1);
    workflow.remove(new Set([claude]));
    expect(workflow.contentNodes).toHaveLength(2);
  });

  it("notices a connection moved to another branch", () => {
    const { workflow, claude } = setup();

    workflow.edges = workflow.edges.map((edge) => ({ ...edge, sourceHandle: "true" }));
    expect(workflow.contentEdges[0].sourceHandle).toBe("true");
    workflow.swapOutputs(claude, "true", "false");
    expect(workflow.contentEdges[1].sourceHandle).toBe("false");
  });

  it("gives back what it was opened with", () => {
    const { source, workflow } = setup();

    expect(workflow.current()).toEqual(source);
    expect(workflow.selected).toBeUndefined();
  });

  it("shows a node's settings only when it's the only one selected", () => {
    const { workflow, claude } = setup();

    workflow.select(claude);
    expect(workflow.selected?.id).toBe(claude);

    workflow.selectAll();
    expect(workflow.selectedIds.size).toBe(3);
    expect(workflow.selected).toBeUndefined();

    workflow.select(null);
    expect(workflow.selectedIds.size).toBe(0);
  });

  it("follows a selection made by the canvas, which sets `selected` on the nodes", () => {
    const { workflow, output } = setup();

    workflow.nodes = workflow.nodes.map((node) => ({ ...node, selected: node.id === output }));
    expect(workflow.selected?.id).toBe(output);
  });

  it("selects what it adds, in place of what was selected", () => {
    const { workflow, claude } = setup();

    workflow.select(claude);
    workflow.addFromPalette("http", {
      x: 0,
      y: 0,
    });

    const added = workflow.selected!;

    expect(added.data.kind).toBe("http");
    expect(workflow.edges.at(-1)).toMatchObject({
      source: claude,
      target: added.id,
    });

    workflow.addAt("output", {
      x: 900,
      y: 900,
    });
    expect(workflow.selected?.data.kind).toBe("output");
    expect(workflow.selected?.position).toEqual({
      x: 900,
      y: 900,
    });
  });

  it("selects pasted and duplicated nodes", () => {
    const { workflow, trigger, claude } = setup();
    const clipboard = new NodeClipboard();

    clipboard.copy(workflow.nodes, workflow.edges, new Set([trigger, claude]));
    workflow.select(trigger);
    workflow.add(clipboard.paste()!);
    expect(workflow.nodes).toHaveLength(5);
    expect(workflow.edges).toHaveLength(3);
    expect(workflow.selectedIds.size).toBe(2);

    workflow.duplicate(new Set([claude]));
    expect(workflow.selected?.data.kind).toBe("claude");
    expect(workflow.selected?.id).not.toBe(claude);
  });

  it("removes a node with its connections, and it's no longer selected", () => {
    const { workflow, claude } = setup();

    workflow.select(claude);
    workflow.remove(new Set([claude]));
    expect(workflow.edges).toEqual([]);
    expect(workflow.selected).toBeUndefined();
  });

  it("undoes and redoes edits, keeping the selection", () => {
    const { workflow, claude } = setup();

    workflow.select(claude);
    workflow.record();
    expect(workflow.canUndo).toBe(false);

    // Not recorded yet: undo records it first, so it's this edit that is undone.
    rename(workflow, claude, "Summary");
    workflow.undo();
    expect(workflow.labelOf(claude)).toBe("Claude");
    expect(workflow.selected?.id).toBe(claude);

    workflow.redo();
    expect(workflow.labelOf(claude)).toBe("Summary");
    expect(workflow.selected?.id).toBe(claude);
    expect(workflow.canRedo).toBe(false);
  });

  it("deselects a node that undo removes", () => {
    const { workflow } = setup();

    workflow.addAt("http", {
      x: 0,
      y: 300,
    });
    workflow.undo();
    expect(workflow.nodes).toHaveLength(3);
    expect(workflow.selected).toBeUndefined();
  });

  it("records an edit after a pause, unless another one follows", () => {
    const { workflow } = setup();

    workflow.meta.name = "Fi";
    const cancel = workflow.recordSoon();

    vi.advanceTimersByTime(200);
    cancel();
    workflow.meta.name = "First";
    workflow.recordSoon();
    vi.advanceTimersByTime(200);
    expect(workflow.canUndo).toBe(false);
    vi.advanceTimersByTime(200);
    expect(workflow.canUndo).toBe(true);

    workflow.undo();
    expect(workflow.meta.name).toBe("Untitled workflow");
    expect(workflow.canUndo).toBe(false);
  });

  it("updates the placeholders that named a renamed node, but not when another workflow opens", () => {
    const { workflow, claude, output, source } = setup();
    const kept = {
      ...makeNode("claude", {
        x: 0,
        y: 0,
      }),
      id: output,
    };

    kept.data = { ...kept.data, config: { ...kept.data.config, prompt: "{{inputs.Claude}}" } } as WorkflowNodeData;
    const withPlaceholder = { ...source, nodes: [...source.nodes.slice(0, 2), kept as WorkflowNode] };
    const prompt = () => (workflow.find(output)!.data.config as { prompt: string }).prompt;

    workflow.open(withPlaceholder);
    workflow.followRenames();
    rename(workflow, claude, "");
    workflow.followRenames();
    rename(workflow, claude, "Summary");
    workflow.followRenames();
    expect(prompt()).toBe("{{inputs.Summary}}");

    workflow.open(withPlaceholder);
    workflow.followRenames();
    expect(prompt()).toBe("{{inputs.Claude}}");
  });

  it("applies a draft as one undo step and keeps the webhook", () => {
    const { source } = setup();
    const webhook = { token: "t" } as Workflow["webhook"];
    const workflow = new OpenWorkflow({
      ...source,
      webhook,
    });

    workflow.applyDraft({
      ...source,
      name: "Draft",
      nodes: source.nodes.slice(0, 1),
      edges: [],
    });
    expect(workflow.meta).toMatchObject({
      name: "Draft",
      webhook,
    });

    workflow.undo();
    expect(workflow.current()).toEqual({
      ...source,
      webhook,
    });
    expect(workflow.canUndo).toBe(false);
  });

  it("forgets the undo steps when another workflow opens", () => {
    const { workflow } = setup();

    workflow.meta.name = "Changed";
    workflow.record();
    workflow.open(starterWorkflow());
    expect(workflow.canUndo).toBe(false);
  });

  it("sets the model only on nodes that have one", () => {
    const { workflow, trigger, claude } = setup();
    const before = workflow.find(trigger);

    workflow.setModel(new Set([trigger, claude]), "claude-haiku-5-5");
    expect(workflow.find(trigger)).toBe(before);
    expect(workflow.find(claude)!.data.config).toMatchObject({ model: "claude-haiku-5-5" });
  });
});
