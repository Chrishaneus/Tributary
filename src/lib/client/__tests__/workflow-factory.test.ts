import { describe, expect, it } from "vitest";
import { freeSpot, makeNode, starterWorkflow, toWorkflow, withDefaultSettings } from "#lib/client/workflow-factory.ts";

describe("freeSpot", () => {
  it("keeps a free position", () => {
    expect(
      freeSpot(
        {
          x: 0,
          y: 0,
        },
        [{ position: { x: 500, y: 0 } }],
      ),
    ).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("moves down past every overlapping node", () => {
    const existing = [{ position: { x: 0, y: 0 } }, { position: { x: 20, y: 110 } }];
    const spot = freeSpot(
      {
        x: 10,
        y: 5,
      },
      existing,
    );

    expect(spot.x).toBe(10);
    expect(existing.every((node) => Math.abs(node.position.y - spot.y) >= 100)).toBe(true);
  });
});

describe("workflow factory", () => {
  it("starts new workflows as trigger → Claude → output, on the workflow's default model", () => {
    const workflow = starterWorkflow();

    expect(workflow.nodes.map((node) => node.data.kind)).toEqual(["trigger", "claude", "output"]);
    expect(workflow.nodes[1].data.config).toMatchObject({ model: "" });
    expect(workflow).not.toHaveProperty("defaultModel");
    expect(workflow.edges).toHaveLength(2);
  });

  it("drops canvas-only fields when building a workflow", () => {
    const node = {
      ...makeNode("template", {
        x: 1,
        y: 2,
      }),
      selected: true,
      measured: { width: 9, height: 9 },
    };
    const workflow = toWorkflow(
      {
        id: "w",
        name: "W",
        description: "",
      },
      [node],
      [],
    );

    expect(Object.keys(workflow.nodes[0]).sort()).toEqual(["data", "id", "position", "type"]);
  });
});

describe("copy and paste", async () => {
  const { copyNodes, pasteClip } = await import("#lib/client/workflow-factory.ts");
  const trigger = {
    ...makeNode("trigger", {
      x: 0,
      y: 0,
    }),
    id: "a",
  };
  const template = {
    ...makeNode("template", {
      x: 280,
      y: 0,
    }),
    id: "b",
  };

  template.data = {
    kind: "template",
    label: "B",
    config: { template: "{{node.a}} and {{node.outside}}", forEach: false },
  };
  const output = {
    ...makeNode("output", {
      x: 560,
      y: 0,
    }),
    id: "c",
  };
  const edges = [
    { id: "ab", source: "a", target: "b" },
    { id: "bc", source: "b", target: "c" },
  ];

  it("copies only connections between copied nodes", () => {
    const clip = copyNodes([trigger, template, output], edges, new Set(["a", "b"]));

    expect(clip.nodes.map((node) => node.id)).toEqual(["a", "b"]);
    expect(clip.edges.map((edge) => edge.id)).toEqual(["ab"]);
  });

  it("pastes with new ids, an offset, rewired connections and updated references", () => {
    const pasted = pasteClip(copyNodes([trigger, template, output], edges, new Set(["a", "b"])), 40);
    const [pastedTrigger, pastedTemplate] = pasted.nodes;

    expect(pastedTrigger.id).not.toBe("a");
    expect(pastedTrigger.position).toEqual({
      x: 40,
      y: 40,
    });
    expect(pasted.edges[0]).toMatchObject({
      source: pastedTrigger.id,
      target: pastedTemplate.id,
    });
    expect((pastedTemplate.data.config as { template: string }).template).toBe(
      `{{node.${pastedTrigger.id}}} and {{node.outside}}`,
    );
  });
});

it("gives nodes saved before a setting existed that setting's default, keeping the ones they have", () => {
  const old = [
    { id: "c", data: { kind: "claude", label: "Claude", config: { model: "claude-opus-5-5", prompt: "Hi" } } },
    { id: "x", data: { kind: "not-a-kind", label: "?", config: { a: 1 } } },
  ];
  const [claude, unknown] = withDefaultSettings(old);

  expect(claude.data.config).toMatchObject({
    provider: "",
    fallbackModel: "",
    model: "claude-opus-5-5",
    prompt: "Hi",
  });
  expect(unknown).toBe(old[1]);
});
