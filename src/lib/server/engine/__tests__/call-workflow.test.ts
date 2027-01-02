import {
  describe,
  expect,
  it,
} from "vitest";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { saveWorkflow } from "#lib/server/storage/workflows.ts";
import {
  edge,
  node,
  recorder,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";
import type { Workflow } from "#lib/common/types";

const signal = () => new AbortController().signal;
const named = (
  id: string,
  workflow: Workflow,
): Workflow => ({ ...workflow, id, name: id });

/** A workflow that calls `target` with its input and outputs the result. */
const caller = (
  id: string,
  target: string,
) =>
  named(
    id,
    makeWorkflow(
      [node("t", "trigger"), node("c", "call", { workflowId: target }), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    ),
  );

describe("Call workflow", () => {
  it("runs the saved workflow once per item of a list", async () => {
    await saveWorkflow(
      named(
        "greet",
        makeWorkflow(
          [node("t", "trigger"), node("tpl", "template", { template: "Hi {{input}}" }), node("o", "output")],
          [edge("t", "tpl"), edge("tpl", "o")],
        ),
      ),
    );

    const recorded = recorder();

    await runWorkflow({
      workflow: makeWorkflow(
        [
          node("t", "trigger"),
          node("c", "call", {
            workflowId: "greet",
            input: "{{item}}",
            forEach: true,
          }),
          node("o", "output"),
        ],
        [edge("t", "c"), edge("c", "o")],
      ),
      triggerInput: '["Ann", "Bo"]',
      report: recorded.emit,
      signal: signal(),
    });

    expect(JSON.parse(recorded.end().outputs.o)).toEqual(["Hi Ann", "Hi Bo"]);
  });

  it("runs the saved workflow with the input and passes on its output", async () => {
    await saveWorkflow(
      named(
        "shout",
        makeWorkflow(
          [node("t", "trigger"), node("tpl", "template", { template: "{{input}}!" }), node("o", "output")],
          [edge("t", "tpl"), edge("tpl", "o")],
        ),
      ),
    );

    const recorded = recorder();

    await runWorkflow({
      workflow: caller("main", "shout"),
      triggerInput: "hi",
      report: recorded.emit,
      signal: signal(),
    });

    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { o: "hi!" },
    });
    expect(recorded.events).toContainEqual({
      type: "node-progress",
      nodeId: "c",
      text: "shout › tpl: done",
    });
  });

  it("returns several results as a JSON object keyed by label", async () => {
    await saveWorkflow(
      named(
        "two",
        makeWorkflow(
          [node("t", "trigger"), node("a", "output", { label: "first" }), node("b", "output", { label: "second" })],
          [edge("t", "a"), edge("t", "b")],
        ),
      ),
    );

    const recorded = recorder();

    await runWorkflow({
      workflow: caller("main", "two"),
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(JSON.parse(recorded.end().outputs.o)).toEqual({
      first: "x",
      second: "x",
    });
  });

  it("stops a loop of calls", async () => {
    await saveWorkflow(caller("ping", "pong"));
    await saveWorkflow(caller("pong", "ping"));

    const recorded = recorder();

    await runWorkflow({
      workflow: caller("ping", "pong"),
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().ok).toBe(false);
    expect(recorded.end().error).toMatch(/loop/);
  });

  it("fails when the workflow doesn't exist", async () => {
    const recorded = recorder();

    await runWorkflow({
      workflow: caller("main", "missing"),
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().error).toMatch(/no saved workflow with the id "missing"/);
  });

  it("fails when the called workflow fails", async () => {
    await saveWorkflow(
      named(
        "broken",
        makeWorkflow(
          [node("t", "trigger"), node("j", "json", { path: "a" }), node("o", "output")],
          [edge("t", "j"), edge("j", "o")],
        ),
      ),
    );

    const recorded = recorder();

    await runWorkflow({
      workflow: caller("main", "broken"),
      triggerInput: "not json",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().error).toMatch(/^"broken" failed: /);
  });
});
