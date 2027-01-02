import {
  connectionsOf,
  inputNodes,
  topologicalOrder,
  upstreamOf,
  WorkflowLoopError,
} from "#lib/common/nodes/graph.ts";
import {
  edge,
  makeWorkflow,
  node,
} from "#lib/testing/workflow-builders.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

/** t → a → c → d, t → b → c, and x on its own. */
const diamond = makeWorkflow(
  [
    node("d", "output"),
    node("c", "merge"),
    node("t", "trigger"),
    node("a", "template"),
    node("b", "template"),
    node("x", "template"),
  ],
  [edge("t", "a"), edge("t", "b"), edge("b", "c"), edge("a", "c"), edge("c", "d")],
);

const ids = (nodes: { id: string }[]) => nodes.map((node) => node.id);

describe("the workflow graph", () => {
  it("orders nodes after everything that feeds into them", () => {
    expect(ids(topologicalOrder(diamond))).toEqual(["t", "x", "a", "b", "c", "d"]);
  });

  it("refuses a loop, and passes over connections to nodes that are gone", () => {
    const { nodes, edges } = diamond;

    expect(() =>
      topologicalOrder({
        nodes,
        edges: [...edges, edge("d", "a")],
      }),
    ).toThrow(WorkflowLoopError);
    expect(
      topologicalOrder({
        nodes,
        edges: [...edges, edge("gone", "a"), edge("d", "gone")],
      }),
    ).toHaveLength(6);
  });

  it("finds what feeds into a node: directly, in the order of the connections, and in all", () => {
    const connections = connectionsOf(diamond);

    expect(ids(inputNodes(connections, "c"))).toEqual(["b", "a"]);
    expect(ids(inputNodes(connections, "x"))).toEqual([]);
    expect([...upstreamOf(connections, "d")].sort()).toEqual(["a", "b", "c", "t"]);
    expect(upstreamOf(connections, "t").size).toBe(0);
  });

  it("lists a node connected twice, such as from both branches of an If, once", () => {
    const { nodes, edges } = diamond;
    const connections = connectionsOf({
      nodes,
      edges: [...edges, edge("b", "c", "false"), edge("gone", "c")],
    });

    expect(ids(inputNodes(connections, "c"))).toEqual(["b", "a"]);
  });
});
