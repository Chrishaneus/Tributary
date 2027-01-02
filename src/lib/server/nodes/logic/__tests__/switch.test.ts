import type { SwitchConfig } from "#lib/common/types";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { chooseBranch } from "#lib/server/nodes/logic/switch.ts";
import {
  edge,
  node,
  recorder,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const base: SwitchConfig = { mode: "equals", field: "", cases: ["bug", "feature", "question"], caseSensitive: false };

describe("chooseBranch", () => {
  it("picks the first matching case, ignoring case and surrounding spaces", () => {
    expect(chooseBranch(base, "  Feature \n")).toEqual({
      branch: "case:feature",
      matched: "feature",
    });
  });

  it("falls back to the default branch", () => {
    expect(chooseBranch(base, "praise")).toEqual({
      branch: "default",
      matched: null,
    });
  });

  it("can match on contained text and be case sensitive", () => {
    expect(
      chooseBranch(
        {
          ...base,
          mode: "contains",
        },
        "This is a BUG report",
      ).branch,
    ).toBe("case:bug");
    expect(
      chooseBranch(
        {
          ...base,
          mode: "contains",
          caseSensitive: true,
        },
        "This is a BUG report",
      ).branch,
    ).toBe("default");
  });

  it("compares a JSON field", () => {
    expect(
      chooseBranch(
        {
          ...base,
          field: "category",
        },
        '{"category": "question"}',
      ).branch,
    ).toBe("case:question");
    expect(() =>
      chooseBranch(
        {
          ...base,
          field: "category",
        },
        "not json",
      ),
    ).toThrow(/not JSON/);
  });
});

it("sends the input down only the matching branch", async () => {
  const recorded = recorder();
  const workflow = makeWorkflow(
    [
      node("t", "trigger"),
      node("s", "switch", { cases: ["bug", "feature"] }),
      node("bug", "output"),
      node("feature", "output"),
      node("other", "output"),
    ],
    [
      edge("t", "s"),
      { ...edge("s", "bug"), sourceHandle: "case:bug" },
      { ...edge("s", "feature"), sourceHandle: "case:feature" },
      { ...edge("s", "other"), sourceHandle: "default" },
    ],
  );

  await runWorkflow({
    workflow,
    triggerInput: "feature",
    report: recorded.emit,
    signal: new AbortController().signal,
  });
  expect(recorded.statusOf("feature")).toBe("node-end");
  expect(recorded.statusOf("bug")).toBe("node-skip");
  expect(recorded.statusOf("other")).toBe("node-skip");
});
