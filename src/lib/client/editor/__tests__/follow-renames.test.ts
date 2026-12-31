import { expect, it } from "vitest";
import { followRenames } from "#lib/client/editor/follow-renames.ts";

const node = (id: string, label: string, config: Record<string, unknown> = {}) => ({ id, data: { label, config } });

it("updates {{inputs.<name>}} in the nodes a renamed node feeds, and nowhere else", () => {
  const nodes = [
    node("a", "Read the feed"),
    node("b", "Other"),
    node("t", "Template", {
      template: "News: {{ inputs.read the feed }} and {{inputs.Other}}",
      list: ["{{inputs.Read the feed}}"],
    }),
    node("far", "Far away", { template: "{{inputs.Read the feed}}" }),
  ];

  const edges = [
    { source: "a", target: "t" },
    { source: "b", target: "t" },
  ];

  const previous = new Map([
    ["a", "Read the feed"],
    ["b", "Other"],
    ["t", "Template"],
    ["far", "Far away"],
  ]);

  const renamed = nodes.map((n) => (n.id === "a" ? node("a", "Fetch news") : n));
  const next = followRenames(renamed, edges, previous)!;
  expect(next.find((n) => n.id === "t")!.data.config).toEqual({
    template: "News: {{inputs.Fetch news}} and {{inputs.Other}}",
    list: ["{{inputs.Fetch news}}"],
  });

  // Not connected from the renamed node, so left alone.
  expect(next.find((n) => n.id === "far")!.data.config).toEqual({ template: "{{inputs.Read the feed}}" });
  expect(followRenames(nodes, edges, previous)).toBeNull();

  // Emptied while typing: nothing follows until there's a name again.
  expect(
    followRenames(
      nodes.map((n) => (n.id === "a" ? node("a", "") : n)),
      edges,
      previous,
    ),
  ).toBeNull();
});
