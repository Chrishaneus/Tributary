import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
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
  vi,
} from "vitest";

const signal = () => new AbortController().signal;

describe("Wait node", () => {
  it("passes its input on after the wait", async () => {
    vi.useFakeTimers();
    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("w", "wait", { seconds: 3 }), node("o", "output")],
      [edge("t", "w"), edge("w", "o")],
    );
    const done = runWorkflow({
      workflow,
      triggerInput: "later",
      report: recorded.emit,
      signal: signal(),
    });

    await vi.advanceTimersByTimeAsync(2999);
    expect(recorded.statusOf("o")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    vi.useRealTimers();
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { o: "later" },
    });
  });

  it("stops waiting when the run is cancelled", async () => {
    const controller = new AbortController();
    const recorded = recorder();
    const workflow = makeWorkflow([node("t", "trigger"), node("w", "wait", { seconds: 3600 })], [edge("t", "w")]);
    const done = runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: controller.signal,
    });

    setTimeout(() => controller.abort(), 20);
    await done;
    expect(recorded.end()).toMatchObject({
      ok: false,
      error: "Run cancelled.",
    });
  });
});
