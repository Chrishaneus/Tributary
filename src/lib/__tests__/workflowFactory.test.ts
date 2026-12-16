import { describe, expect, it } from "vitest";
import { freeSpot, makeNode, starterWorkflow, toWorkflow } from "../workflowFactory";

describe("freeSpot", () => {
  it("keeps a free position", () => {
    expect(freeSpot({ x: 0, y: 0 }, [{ position: { x: 500, y: 0 } }])).toEqual({ x: 0, y: 0 });
  });

  it("moves down past every overlapping node", () => {
    const existing = [{ position: { x: 0, y: 0 } }, { position: { x: 20, y: 110 } }];
    const spot = freeSpot({ x: 10, y: 5 }, existing);
    expect(spot.x).toBe(10);
    expect(existing.every((n) => Math.abs(n.position.y - spot.y) >= 100)).toBe(true);
  });
});

describe("workflow factory", () => {
  it("starts new workflows as trigger → Claude → output with the given model", () => {
    const wf = starterWorkflow("claude-sonnet-5-5");
    expect(wf.nodes.map((n) => n.data.kind)).toEqual(["trigger", "claude", "output"]);
    expect(wf.nodes[1].data.config).toMatchObject({ model: "claude-sonnet-5-5" });
    expect(wf.edges).toHaveLength(2);
  });

  it("drops canvas-only fields when building a workflow", () => {
    const node = { ...makeNode("template", { x: 1, y: 2 }, "m"), selected: true, measured: { width: 9, height: 9 } };
    const wf = toWorkflow({ id: "w", name: "W", description: "" }, [node], []);
    expect(Object.keys(wf.nodes[0]).sort()).toEqual(["data", "id", "position", "type"]);
  });
});
