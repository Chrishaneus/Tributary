import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { runCode } from "#lib/server/nodes/logic/code.ts";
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

describe("Code node", () => {
  it("returns text as it is, and other values as JSON", async () => {
    expect((await runCode("return input.toUpperCase();", "hi", 5)).text).toBe("HI");
    expect(JSON.parse((await runCode("return { n: data.items.length };", '{"items":[1,2,3]}', 5)).text)).toEqual({
      n: 3,
    });
    expect((await runCode("return null;", "x", 5)).text).toBe("");
  });

  it("gives `data` as null when the input isn't JSON", async () => {
    expect((await runCode("return String(data);", "plain", 5)).text).toBe("null");
  });

  it("captures console.log lines", async () => {
    const result = await runCode('console.log("seen", 1, { a: 2 }); return "ok";', "", 5);
    expect(result.meta).toEqual({ logs: ['seen 1 {"a":2}'] });
  });

  it("explains errors in the code", async () => {
    await expect(runCode("return input.nope.deeper;", "x", 5)).rejects.toThrow(/^TypeError: /);
    await expect(runCode("return (", "x", 5)).rejects.toThrow(/SyntaxError/);
  });

  it("can't reach Node, the network or files", async () => {
    const result = await runCode(
      "return [typeof process, typeof require, typeof fetch, typeof globalThis.Deno, typeof XMLHttpRequest].join(',');",
      "",
      5,
    );
    expect(result.text).toBe("undefined,undefined,undefined,undefined,undefined");
  });

  it("stops code that runs too long or uses too much memory", async () => {
    await expect(runCode("while (true) {}", "", 1)).rejects.toThrow(
      "The code ran longer than 1 seconds and was stopped.",
    );
    // Each step keeps a new 1 MB string, so the 32 MB limit is reached in about 30 steps.
    await expect(
      runCode('const kept = []; const mb = "x".repeat(1e6); while (true) kept.push(mb + kept.length);', "", 10),
    ).rejects.toThrow(/more than 32 MB/);
  }, 20_000);

  it("runs as a step in a workflow", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "code", { code: "return input.split(',').map(Number);" }), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "1,2,3",
      report: recorded.emit,
      signal: new AbortController().signal,
    });
    expect(JSON.parse(recorded.end().outputs.o)).toEqual([1, 2, 3]);
  });
});

it("fails the run also when the code throws an empty text", async () => {
  const { emit, end } = recorder();

  await runWorkflow({
    workflow: makeWorkflow(
      [node("t", "trigger"), node("c", "code", { code: 'throw "";' }), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    ),
    report: emit,
    signal: new AbortController().signal,
  });

  expect(end()).toMatchObject({
    type: "run-end",
    ok: false,
    error: "The step failed without saying why.",
  });
});

it.each([
  ["endless recursion", "function again() { again(); } again();"],
  ["very deep nesting", 'return eval("(".repeat(20000));'],
])("stops %s, and runs other code afterwards", async (_what, code) => {
  // It took ten of them to break the engine.
  for (let i = 0; i < 12; i++) {
    await expect(runCode(code, "", 5)).rejects.toThrow("calls itself too many times, or is nested too deeply");
  }

  expect((await runCode("return 1 + 1;", "", 5)).text).toBe("2");
});
