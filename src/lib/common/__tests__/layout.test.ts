import { describe, expect, it } from "vitest";
import { autoLayout } from "#lib/common/layout.ts";

const n = (id: string, y = 0) => ({ id, position: { x: Math.random() * 900, y } });

describe("autoLayout", () => {
  it("puts each node one column after its furthest input", () => {
    const pos = autoLayout(
      [n("t"), n("a"), n("b"), n("join")],
      [
        { source: "t", target: "a" },
        { source: "a", target: "b" },
        { source: "t", target: "join" },
        { source: "b", target: "join" },
      ],
    );
    expect([...pos.values()].map((p) => p.x)).toEqual([0, 280, 560, 840]);
  });

  it("stacks branches in a column, centered, ordered by their inputs' rows", () => {
    const pos = autoLayout(
      [n("t"), n("if"), n("yes", 500), n("no", -500)],
      [
        { source: "t", target: "if" },
        { source: "if", target: "yes" },
        { source: "if", target: "no" },
      ],
    );

    expect(pos.get("no")!.y).toBe(-65);
    expect(pos.get("yes")!.y).toBe(65);
    expect(pos.get("t")!.y).toBe(0);
  });

  it("leaves a workflow with a loop as it is", () => {
    const nodes = [n("a"), n("b")];
    const pos = autoLayout(nodes, [
      { source: "a", target: "b" },
      { source: "b", target: "a" },
    ]);
    expect(pos.get("a")).toEqual(nodes[0].position);
  });
});
