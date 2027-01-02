import type { SplitConfig } from "#lib/common/types";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import {
  filterItems,
  mergeInputs,
  pickJson,
  splitItems,
} from "#lib/server/nodes/data/data.ts";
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

const signal = () => new AbortController().signal;

describe("Split and JSON nodes", () => {
  it.each([
    [{ mode: "lines", separator: "" }, "a\n\n b \r\nc", ["a", "b", "c"]],
    [{ mode: "separator", separator: ";" }, "x; y;;z", ["x", "y", "z"]],
    [{ mode: "json", separator: "" }, '[1, {"a": 2}]', [1, { a: 2 }]],
  ] as const)("splits %j", (config, input, expected) => {
    expect(JSON.parse(splitItems(config as SplitConfig, input).output)).toEqual(expected);
  });

  it("rejects JSON that isn't a list", () => {
    expect(() =>
      splitItems(
        {
          mode: "json",
          separator: "",
        },
        '{"a":1}',
      ),
    ).toThrow(/not a list/);
  });

  it("picks fields from JSON", () => {
    const input = '{"items": [{"title": "First"}], "count": 2}';

    expect(
      pickJson(
        {
          path: "items.0.title",
          pretty: false,
        },
        input,
      ).output,
    ).toBe("First");
    expect(
      pickJson(
        {
          path: "count",
          pretty: false,
        },
        input,
      ).output,
    ).toBe("2");
    expect(
      pickJson(
        {
          path: "items",
          pretty: false,
        },
        input,
      ).output,
    ).toBe('[{"title":"First"}]');
    expect(() =>
      pickJson(
        {
          path: "nope",
          pretty: false,
        },
        input,
      ),
    ).toThrow(/no field "nope"/);
  });
});

describe("Merge node", () => {
  const inputs = [
    { nodeId: "a", label: "Summary", output: "short text" },
    { nodeId: "b", label: "Data", output: '{"count": 2}' },
    { nodeId: "c", label: "Summary", output: "again" },
  ];

  it("combines inputs into an object by node name, keeping JSON as JSON", () => {
    expect(
      JSON.parse(
        mergeInputs(
          {
            mode: "object",
            separator: "",
          },
          inputs,
        ).output,
      ),
    ).toEqual({
      Summary: "short text",
      Data: { count: 2 },
      "Summary (2)": "again",
    });
  });

  it("combines inputs into a list, or joins them as text", () => {
    expect(
      JSON.parse(
        mergeInputs(
          {
            mode: "list",
            separator: "",
          },
          inputs,
        ).output,
      ),
    ).toEqual(["short text", { count: 2 }, "again"]);
    expect(
      mergeInputs(
        {
          mode: "text",
          separator: " | ",
        },
        inputs,
      ).output,
    ).toBe('short text | {"count": 2} | again');
  });

  it("waits for both branches and merges them in a run", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("a", "template", { template: "A:{{input}}" }),
        node("b", "template", { template: "B:{{input}}" }),
        node("m", "merge", { mode: "object" }),
        node("o", "output"),
      ],
      [edge("t", "a"), edge("t", "b"), edge("a", "m"), edge("b", "m"), edge("m", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(JSON.parse(recorded.end().outputs.o)).toEqual({
      a: "A:x",
      b: "B:x",
    });
  });
});

describe("Filter node", () => {
  const base = { mode: "contains", value: "bug", field: "", caseSensitive: false, keep: "matching" } as const;

  it("keeps text items that match, or the ones that don't", () => {
    const input = JSON.stringify(["Fix BUG in login", "Add feature", "bug: crash"]);

    expect(JSON.parse(filterItems(base, input).output)).toEqual(["Fix BUG in login", "bug: crash"]);
    expect(
      JSON.parse(
        filterItems(
          {
            ...base,
            keep: "non-matching",
          },
          input,
        ).output,
      ),
    ).toEqual(["Add feature"]);
    expect(filterItems(base, input).meta).toEqual({
      kept: 2,
      total: 3,
    });
  });

  it("filters objects by a JSON field, such as issues by author", () => {
    const issues = JSON.stringify([
      { number: 1, author: "ann" },
      { number: 2, author: "bo" },
      { number: 3, author: "ann" },
    ]);
    const kept = JSON.parse(
      filterItems(
        {
          ...base,
          mode: "field",
          field: "author",
          value: "ann",
        },
        issues,
      ).output,
    );

    expect(kept.map((item: { number: number }) => item.number)).toEqual([1, 3]);
  });

  it("explains when the input isn't a list", () => {
    expect(() => filterItems(base, "plain")).toThrow(/needs a JSON list/);
    expect(() => filterItems(base, '{"a":1}')).toThrow(/not a single value/);
  });
});
