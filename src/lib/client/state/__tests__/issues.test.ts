import { nodeIssues, setNodeIssues } from "#lib/client/state/issues.svelte.ts";
import type { Issue } from "#lib/common/types";
import {
  beforeEach,
  expect,
  it,
} from "vitest";

const issue = (
  nodeId: string,
  message: string,
): Issue => ({ nodeId, message, severity: "error" });

beforeEach(() => setNodeIssues([]));

it("groups the problems by node, and forgets those that are solved", () => {
  setNodeIssues([issue("a", "one"), issue("b", "two"), issue("a", "three"), { severity: "error", message: "none" }]);
  expect(nodeIssues).toEqual({
    a: [issue("a", "one"), issue("a", "three")],
    b: [issue("b", "two")],
  });

  setNodeIssues([issue("b", "two")]);
  expect(nodeIssues).toEqual({ b: [issue("b", "two")] });
});

it("leaves a node's list alone when it has the same problems, so the node isn't redrawn", () => {
  setNodeIssues([issue("a", "one"), issue("b", "two")]);
  const unchanged = nodeIssues.a;
  const before = nodeIssues.b;

  setNodeIssues([issue("a", "one"), issue("b", "changed")]);
  expect(nodeIssues.a).toBe(unchanged);
  expect(nodeIssues.b).not.toBe(before);
  expect(nodeIssues.b[0].message).toBe("changed");
});
