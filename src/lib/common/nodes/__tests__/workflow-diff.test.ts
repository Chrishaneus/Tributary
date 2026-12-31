import { expect, it } from "vitest";
import { changesSomething, workflowDiff } from "#lib/common/nodes/workflow-diff.ts";
import { edge, node } from "#lib/testing/workflow-builders.ts";

it("lists the nodes and connections a change adds, removes and changes", () => {
  const before = {
    name: "Feed",
    description: "",
    nodes: [node("t", "trigger"), node("feed", "rss", { url: "https://a.example/feed" }), node("out", "output")],
    edges: [edge("t", "feed"), edge("feed", "out")],
  };

  const after = {
    name: "Feed digest",
    description: "",
    nodes: [
      node("t", "trigger"),
      {
        ...node("feed", "rss", { url: "https://b.example/feed" }),
        data: { ...node("feed", "rss", { url: "https://b.example/feed" }).data, label: "Read feed" },
      },
      node("check", "approval"),
    ],
    edges: [edge("t", "feed"), edge("feed", "check")],
  };

  const diff = workflowDiff(before, after);

  expect(diff).toEqual({
    renamed: { from: "Feed", to: "Feed digest" },
    describedDifferently: false,
    added: ["check"],
    removed: ["out"],
    changed: [{ label: "Read feed", what: ['name (was "feed")', "url"] }],
    connections: { added: 1, removed: 1 },
  });

  expect(changesSomething(diff)).toBe(true);
  expect(changesSomething(workflowDiff(before, before))).toBe(false);
});
