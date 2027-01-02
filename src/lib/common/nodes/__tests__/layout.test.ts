import {
  describe,
  expect,
  it,
} from "vitest";
import { autoLayout } from "#lib/common/nodes/layout.ts";

const nodeAt = (
  id: string,
  y = 0,
) => ({ id, position: { x: Math.random() * 900, y } });

describe("autoLayout", () => {
  it("puts each node one column after its furthest input", () => {
    const positions = autoLayout(
      [nodeAt("t"), nodeAt("a"), nodeAt("b"), nodeAt("join")],
      [
        { source: "t", target: "a" },
        { source: "a", target: "b" },
        { source: "t", target: "join" },
        { source: "b", target: "join" },
      ],
    );
    expect([...positions.values()].map((position) => position.x)).toEqual([0, 280, 560, 840]);
  });

  it("stacks branches in a column, centered, ordered by their inputs' rows", () => {
    const positions = autoLayout(
      [nodeAt("t"), nodeAt("if"), nodeAt("yes", 500), nodeAt("no", -500)],
      [
        { source: "t", target: "if" },
        { source: "if", target: "yes" },
        { source: "if", target: "no" },
      ],
    );

    expect(positions.get("no")!.y).toBe(-65);
    expect(positions.get("yes")!.y).toBe(65);
    expect(positions.get("t")!.y).toBe(0);
  });

  it("passes over connections from nodes that are gone", () => {
    const positions = autoLayout([nodeAt("a")], [{ source: "gone", target: "a" }]);

    expect(positions.get("a")).toEqual({
      x: 0,
      y: 0,
    });
  });

  it("leaves a workflow with a loop as it is", () => {
    const nodes = [nodeAt("a"), nodeAt("b")];
    const positions = autoLayout(nodes, [
      { source: "a", target: "b" },
      { source: "b", target: "a" },
    ]);

    expect(positions.get("a")).toEqual(nodes[0].position);
  });
});
