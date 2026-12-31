import { describe, expect, it } from "vitest";
import { makeNode } from "#lib/client/nodes/node-factory.ts";
import { starterWorkflow, toWorkflow } from "#lib/client/workflow-factory.ts";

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
