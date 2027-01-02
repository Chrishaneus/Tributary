import {
  addFromPalette,
  addNodeAfter,
  alignNodes,
  connectionCount,
  deleteNodes,
  disconnectNodes,
  duplicateNodes,
  insertOnEdge,
  outputsOf,
} from "#lib/client/nodes/node-actions.ts";
import type { FlowNode } from "#lib/client/nodes/types.ts";
import type { NodeKind } from "#lib/common/types";
import { flowNode } from "#lib/testing/editor-builders.ts";
import { edge } from "#lib/testing/workflow-builders.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const graph = () => ({
  nodes: [
    flowNode("t", "trigger", { x: 0 }),
    flowNode("if", "condition", { x: 300 }),
    flowNode("a", "template", { x: 600 }),
    flowNode("o", "output", { x: 900 }),
  ],
  edges: [edge("t", "if"), edge("if", "a", "true"), edge("a", "o")],
});

describe("node actions", () => {
  it("lists a node's outputs, with the error branch when it's on", () => {
    const { nodes } = graph();

    expect(outputsOf(nodes[0]).map((output) => output.label)).toEqual(["output"]);
    expect(outputsOf(nodes[1]).map((output) => output.id)).toEqual(["true", "false"]);
    expect(outputsOf(nodes[3])).toEqual([]);

    const withErrors = { ...nodes[2], data: { ...nodes[2].data, errorBranch: true } } as FlowNode;

    expect(outputsOf(withErrors).map((output) => output.id)).toEqual([undefined, "error"]);
  });

  it("duplicates one node beside the original, unconnected and selected", () => {
    const start = graph();
    const result = duplicateNodes(start, new Set(["a"]));

    expect(result.nodes).toHaveLength(5);
    expect(result.edges).toHaveLength(3);

    const [copy] = result.added;

    expect(copy.id).not.toBe("a");
    expect(copy.selected).toBe(true);
    expect(copy.position.x).toBe(600);
    expect(copy.position.y).toBeGreaterThan(0);
  });

  it("duplicates several nodes with the connections between them", () => {
    const result = duplicateNodes(graph(), new Set(["if", "a"]));

    expect(result.added).toHaveLength(2);
    expect(result.edges).toHaveLength(4);

    const copied = result.edges.at(-1)!;

    expect(copied.sourceHandle).toBe("true");
    expect(result.added.map((node) => node.id)).toEqual(expect.arrayContaining([copied.source, copied.target]));
  });

  it("deletes nodes with their connections, and disconnects without deleting", () => {
    expect(deleteNodes(graph(), new Set(["a"]))).toMatchObject({
      nodes: { length: 3 },
      edges: [edge("t", "if")],
    });
    const result = disconnectNodes(graph(), new Set(["if"]));

    expect(result.nodes).toHaveLength(4);
    expect(result.edges).toEqual([edge("a", "o")]);
    expect(connectionCount(graph().edges, new Set(["if"]))).toBe(2);
  });

  it("adds a node after another, connected from the chosen branch", () => {
    const start = graph();
    const result = addNodeAfter({
      graph: start,
      from: start.nodes[1],
      kind: "wait",
      branch: "false",
    });

    expect(result.edges.at(-1)).toMatchObject({
      source: "if",
      target: result.added.id,
      sourceHandle: "false",
    });

    // Placed to the right, and moved down off the node already there.
    expect(result.added.position.x).toBe(580);
    expect(result.added.position.y).toBeGreaterThanOrEqual(0);
  });

  it("inserts a node into a connection, keeping the branch it came from", () => {
    const result = insertOnEdge(graph(), "if-a-true", "wait")!;
    const id = result.added.id;

    expect(result.edges.find((edge) => edge.id === "if-a-true")).toBeUndefined();
    expect(result.edges).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          source: "if",
          target: id,
          sourceHandle: "true",
        }),
        expect.objectContaining({
          source: id,
          target: "a",
        }),
      ]),
    );
    expect(insertOnEdge(graph(), "if-a-true", "trigger")).toBeNull();
  });

  it("aligns nodes on their left edges, tops or middles", () => {
    const nodes = [
      flowNode("a", "template", {
        x: 100,
        y: 50,
      }),
      flowNode("b", "template", {
        x: 40,
        y: 200,
      }),
      flowNode("c", "template", {
        x: 500,
        y: 0,
      }),
    ];
    const ids = new Set(["a", "b"]);

    expect(alignNodes(nodes, ids, "left").map((node) => node.position.x)).toEqual([40, 40, 500]);
    expect(alignNodes(nodes, ids, "top").map((node) => node.position.y)).toEqual([50, 50, 0]);
    expect(alignNodes(nodes, ids, "middle").map((node) => node.position.y)).toEqual([125, 125, 0]);
    expect(alignNodes(nodes, new Set(["a"]), "left")).toBe(nodes);
  });
});

describe("adding a node from the palette", () => {
  const middle = { x: 50, y: 50 };

  it("connects it after the selected node when that node has one output", () => {
    const start = graph();
    const result = addFromPalette({
      graph: start,
      kind: "wait",
      from: start.nodes[2],
      fallback: middle,
    });

    expect(result.edges.at(-1)).toMatchObject({
      source: "a",
      target: result.added.id,
    });
    expect(result.edges.at(-1)).not.toHaveProperty("sourceHandle");
    expect(result.added.position.x).toBeGreaterThan(start.nodes[2].position.x);
  });

  it("puts it beside a node with branches, or an Output, without connecting it", () => {
    for (const kind of ["condition", "switch", "classify", "approval", "output"] as NodeKind[]) {
      const start = {
        nodes: [
          flowNode("from", kind, {
            x: 300,
            y: 100,
          }),
        ],
        edges: [],
      };
      const result = addFromPalette({
        graph: start,
        kind: "wait",
        from: start.nodes[0],
        fallback: middle,
      });

      expect(result.edges, kind).toEqual([]);
      expect(result.added.position.x, kind).toBeGreaterThan(300);
      expect(result.added.selected, kind).toBe(true);
    }
  });

  it("doesn't connect a new trigger, and puts a node in the middle when nothing is selected", () => {
    const start = graph();

    expect(
      addFromPalette({
        graph: start,
        kind: "trigger",
        from: start.nodes[2],
        fallback: middle,
      }).edges,
    ).toEqual(start.edges);
    const alone = addFromPalette({
      graph: { nodes: [], edges: [] },
      kind: "wait",
      fallback: middle,
    });

    expect(alone.added.position).toEqual(middle);
    expect(alone.edges).toEqual([]);
  });
});
