import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { apiError } from "#lib/testing/claude-errors.ts";
import {
  edge,
  node,
  recorder,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// Claude calls are replaced with a fake that echoes the prompt, so tests cost nothing.
const runClaude = vi.hoisted(() => vi.fn());

vi.mock("#lib/server/claude/client.ts", () => ({ runClaude }));

type ClaudeCall = Parameters<typeof import("#lib/server/claude/client.ts").runClaude>[0];

beforeEach(() => {
  runClaude.mockReset();
  runClaude.mockImplementation(async ({ prompt, onText }: ClaudeCall) => {
    onText(`echo:${prompt}`);
    return { text: `echo:${prompt}`, meta: { outputTokens: 1 } };
  });
});

const signal = () => new AbortController().signal;

describe("runWorkflow", () => {
  it("runs nodes in dependency order and passes outputs along", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("out", "output"), node("tpl", "template", { template: "<{{input}}>" }), node("t", "trigger")],
      [edge("t", "tpl"), edge("tpl", "out")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "hello",
      report: recorded.emit,
      signal: signal(),
    });

    const starts = recorded.events
      .filter((event) => event.type === "node-start")
      .map((event) => ("nodeId" in event ? event.nodeId : ""));

    expect(starts).toEqual(["t", "tpl", "out"]);
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { out: "<hello>" },
    });
  });

  it("uses the trigger's sample input when no input is given", async () => {
    const recorded = recorder();

    await runWorkflow({
      workflow: makeWorkflow([node("t", "trigger", { sampleInput: "sample" }), node("o", "output")], [edge("t", "o")]),
      triggerInput: "",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().outputs).toEqual({ o: "sample" });
  });

  it("joins multiple inputs with blank lines", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("a", "trigger", { sampleInput: "A" }), node("b", "trigger", { sampleInput: "B" }), node("o", "output")],
      [edge("a", "o"), edge("b", "o")],
    );

    await runWorkflow({
      workflow,
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().outputs.o).toBe("A\n\nB");
  });

  it("lets a node with several inputs use each by its node's name", async () => {
    const recorded = recorder();
    const named = (
      original: ReturnType<typeof node>,
      label: string,
    ) => ({
      ...original,
      data: { ...original.data, label },
    });
    const workflow = makeWorkflow(
      [
        named(node("a", "trigger", { sampleInput: "A" }), "First source"),
        named(node("b", "trigger", { sampleInput: "B" }), "Second source"),
        node("tpl", "template", { template: "2nd={{inputs.Second source}} 1st={{inputs.first source}}" }),
        node("o", "output"),
      ],
      [edge("a", "tpl"), edge("b", "tpl"), edge("tpl", "o")],
    );

    await runWorkflow({
      workflow,
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().outputs.o).toBe("2nd=B 1st=A");
  });

  it("takes only the matching branch of an If node and skips the other", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("if", "condition", {
          mode: "contains",
          value: "urgent",
        }),
        node("yes", "output"),
        node("no", "output"),
      ],
      [edge("t", "if"), edge("if", "yes", "true"), edge("if", "no", "false")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "This is URGENT",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.statusOf("yes")).toBe("node-end");
    expect(recorded.statusOf("no")).toBe("node-skip");

    // The branch is reported, so the editor can show which way the run went.
    expect(recorded.events).toContainEqual(
      expect.objectContaining({
        type: "node-end",
        nodeId: "if",
        branch: "true",
      }),
    );
    expect(recorded.events.find((event) => event.type === "node-end" && event.nodeId === "t")).not.toHaveProperty(
      "branch",
    );
  });

  it("takes the branch of the category a Classify node picks, passing the input through", async () => {
    runClaude.mockResolvedValue({
      text: '{"reason":"asks how","category":"question"}',
      meta: {},
    });
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "classify", { categories: ["question", "bug"] }),
        node("q", "output"),
        node("b", "output"),
        node("o", "output"),
      ],
      [edge("t", "c"), edge("c", "q", "category:question"), edge("c", "b", "category:bug"), edge("c", "o", "other")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "How do I export?",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.statusOf("b")).toBe("node-skip");
    expect(recorded.statusOf("o")).toBe("node-skip");
    expect(recorded.end().outputs).toEqual({ q: "How do I export?" });
    expect(recorded.events).toContainEqual(
      expect.objectContaining({
        type: "node-end",
        nodeId: "c",
        meta: expect.objectContaining({ reason: "asks how" }),
      }),
    );
  });

  it("sends a failure down the error branch and goes on with the run", async () => {
    runClaude.mockRejectedValue(new Error("model overloaded"));
    const failing = { ...node("c", "claude"), data: { ...node("c", "claude").data, errorBranch: true } };
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        failing,
        node("ok", "output"),
        node("tpl", "template", { template: "Failed: {{input}}" }),
        node("failure", "output"),
      ],
      [edge("t", "c"), edge("c", "ok"), edge("c", "tpl", "error"), edge("tpl", "failure")],
    );

    const recorded = recorder();

    await runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });

    expect(recorded.events).toContainEqual({
      type: "node-error",
      nodeId: "c",
      error: "model overloaded",
      handled: true,
    });
    expect(recorded.statusOf("ok")).toBe("node-skip");
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { failure: "Failed: model overloaded" },
    });
  });

  it("goes on with the error as the node's output, and lets the nodes beside it finish", async () => {
    runClaude.mockImplementation(async ({ prompt }: ClaudeCall) => {
      if (prompt === "first") {
        throw new Error("declined");
      }

      await new Promise((resolve) => setTimeout(resolve, 20));
      return { text: "found nothing", meta: {} };
    });

    const failing = node("a", "claude", { prompt: "first" });
    const recorded = recorder();

    await runWorkflow({
      workflow: makeWorkflow(
        [
          node("t", "trigger"),
          { ...failing, data: { ...failing.data, goOnAfterFailure: true } },
          node("b", "claude", { prompt: "second" }),
          node("o", "output"),
        ],
        [edge("t", "a"), edge("t", "b"), edge("a", "o"), edge("b", "o")],
      ),
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });

    expect(recorded.events).toContainEqual({
      type: "node-error",
      nodeId: "a",
      error: "declined",
      handled: true,
      wentOn: true,
    });
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { o: `"${failing.data.label}" failed: declined\n\nfound nothing` },
    });
  });

  it("ends a cancelled run also at a node that goes on after a failure", async () => {
    const cancel = new AbortController();

    runClaude.mockImplementation(async () => {
      cancel.abort();
      throw new Error("stopped");
    });

    const claude = node("c", "claude", {
      prompt: "{{item}}",
      forEach: true,
    });
    const recorded = recorder();

    await runWorkflow({
      workflow: makeWorkflow(
        [node("t", "trigger"), { ...claude, data: { ...claude.data, goOnAfterFailure: true } }, node("o", "output")],
        [edge("t", "c"), edge("c", "o")],
      ),
      triggerInput: '["x", "y"]',
      report: recorded.emit,
      signal: cancel.signal,
    });
    expect(recorded.end()).toMatchObject({
      ok: false,
      error: "Run cancelled.",
    });
    expect(recorded.statusOf("o")).toBeUndefined();
  });

  it("skips the error branch when the node succeeds", async () => {
    const templateNode = node("a", "template", { template: "fine" });
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        { ...templateNode, data: { ...templateNode.data, errorBranch: true } },
        node("ok", "output"),
        node("err", "output"),
      ],
      [edge("t", "a"), edge("a", "ok"), edge("a", "err", "error")],
    );

    const recorded = recorder();

    await runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.statusOf("err")).toBe("node-skip");
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { ok: "fine" },
    });
  });

  it("skips everything downstream of a skipped node", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("if", "condition", {
          mode: "equals",
          value: "yes",
        }),
        node("tpl", "template"),
        node("o", "output"),
      ],
      [edge("t", "if"), edge("if", "tpl", "true"), edge("tpl", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "no",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.statusOf("tpl")).toBe("node-skip");
    expect(recorded.statusOf("o")).toBe("node-skip");
    expect(recorded.end().ok).toBe(true);
  });

  it.each([
    ["contains", "BC", false, "abc", true],
    ["contains", "BC", true, "abc", false],
    ["equals", " abc ", false, "ABC", true],
    ["regex", "^a.c$", false, "ABC", true],
  ] as const)("If %s %j (case sensitive: %s) on %j is %s", async (mode, value, caseSensitive, input, expected) => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("if", "condition", {
          mode,
          value,
          caseSensitive,
        }),
        node("o", "output"),
      ],
      [edge("t", "if"), edge("if", "o", "true")],
    );

    await runWorkflow({
      workflow,
      triggerInput: input,
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.statusOf("o")).toBe(expected ? "node-end" : "node-skip");
  });

  it("refuses to run a workflow with a loop", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("a", "template"), node("b", "template")],
      [edge("t", "a"), edge("a", "b"), edge("b", "a")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end()).toMatchObject({ ok: false });
    expect(recorded.end().error).toMatch(/loop/);
    expect(recorded.events.some((event) => event.type === "node-start")).toBe(false);
  });

  it("sends the rendered prompt and system prompt to Claude and streams its text", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "claude", {
          prompt: "Say {{input}}",
          system: "Be {{node.t}}",
        }),
        node("o", "output"),
      ],
      [edge("t", "c"), edge("c", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "hi",
      report: recorded.emit,
      signal: signal(),
    });
    expect(runClaude).toHaveBeenCalledOnce();
    expect(runClaude.mock.calls[0][0].prompt).toBe("Say hi");
    expect(runClaude.mock.calls[0][0].system).toBe("Be hi");
    expect(recorded.events).toContainEqual({
      type: "node-delta",
      nodeId: "c",
      text: "echo:Say hi",
    });
    expect(recorded.end().outputs.o).toBe("echo:Say hi");
  });

  it("stops at the first failing node and reports the error", async () => {
    runClaude.mockRejectedValueOnce(new Error("boom"));
    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "claude"), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "hi",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.events).toContainEqual({
      type: "node-error",
      nodeId: "c",
      error: "boom",
    });
    expect(recorded.statusOf("o")).toBeUndefined();
    expect(recorded.end()).toMatchObject({
      ok: false,
      error: "boom",
    });
  });

  it("rejects an empty Claude prompt without calling Claude", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "claude", { prompt: "{{input}}" })],
      [edge("t", "c")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "",
      report: recorded.emit,
      signal: signal(),
    });
    expect(runClaude).not.toHaveBeenCalled();
    expect(recorded.end().error).toMatch(/prompt is empty/);
  });

  it("stops before the next node once the run is cancelled", async () => {
    const controller = new AbortController();

    runClaude.mockImplementationOnce(async () => {
      controller.abort();
      return { text: "done", meta: {} };
    });

    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "claude"), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "hi",
      report: recorded.emit,
      signal: controller.signal,
    });
    expect(recorded.statusOf("o")).toBeUndefined();
    expect(recorded.end()).toMatchObject({
      ok: false,
      error: "Run cancelled.",
    });
  });
});

describe("runWorkflow validation", () => {
  it("refuses to start when the workflow has errors, and returns the problems", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow([node("t", "trigger"), node("o", "output")], []);

    await runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.events.some((event) => event.type === "node-start")).toBe(false);
    expect(recorded.end().ok).toBe(false);
    expect(recorded.end().issues).toContainEqual(
      expect.objectContaining({
        nodeId: "o",
        severity: "error",
      }),
    );
  });
});

describe("JSON output and JSON field conditions", () => {
  it("branches on a field of Claude's JSON reply", async () => {
    runClaude.mockResolvedValueOnce({
      text: '{"urgency":"urgent","meta":{"tier":"gold"}}',
      meta: {},
    });
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "claude", {
          outputFormat: "json",
          jsonSchema: '{"type":"object"}',
        }),
        node("if", "condition", {
          mode: "field",
          field: "meta.tier",
          value: "GOLD",
        }),
        node("yes", "output"),
        node("no", "output"),
      ],
      [edge("t", "c"), edge("c", "if"), edge("if", "yes", "true"), edge("if", "no", "false")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.statusOf("yes")).toBe("node-end");
    expect(recorded.statusOf("no")).toBe("node-skip");
  });

  it("explains when the input to a JSON field condition isn't JSON", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("if", "condition", {
          mode: "field",
          field: "a",
          value: "b",
        }),
        node("o", "output"),
      ],
      [edge("t", "if"), edge("if", "o", "true")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "plain text",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().error).toMatch(/not JSON/);
  });
});

it("streams Claude's thinking summary as node-thinking events", async () => {
  runClaude.mockImplementationOnce(async ({ onText, onThinking }: ClaudeCall) => {
    onThinking?.("pondering");
    onText("answer");
    return { text: "answer", meta: {} };
  });

  const recorded = recorder();

  await runWorkflow({
    workflow: makeWorkflow([node("t", "trigger"), node("c", "claude", { showThinking: true })], [edge("t", "c")]),
    triggerInput: "x",
    report: recorded.emit,
    signal: signal(),
  });
  expect(recorded.events).toContainEqual({
    type: "node-thinking",
    nodeId: "c",
    text: "pondering",
  });
});

describe("parallel branches", () => {
  const fanOut = () =>
    makeWorkflow(
      [node("t", "trigger"), node("a", "claude"), node("b", "claude"), node("o", "output")],
      [edge("t", "a"), edge("t", "b"), edge("a", "o"), edge("b", "o")],
    );

  it("runs independent branches at the same time and waits for both before joining", async () => {
    const order: string[] = [];

    runClaude.mockImplementation(async ({ prompt }: ClaudeCall) => {
      order.push(`start ${prompt}`);
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push(`end ${prompt}`);
      return { text: prompt.toUpperCase(), meta: {} };
    });

    const recorded = recorder();
    const workflow = fanOut();

    workflow.nodes[1].data.config = { ...workflow.nodes[1].data.config, prompt: "a" };
    workflow.nodes[2].data.config = { ...workflow.nodes[2].data.config, prompt: "b" };
    await runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(order.slice(0, 2)).toEqual(["start a", "start b"]);
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { o: "A\n\nB" },
    });
  });

  it("cancels the other branch when one fails", async () => {
    runClaude.mockImplementation(async ({ prompt, signal: itemSignal }: ClaudeCall) => {
      if (prompt === "fail") {
        throw new Error("branch failed");
      }

      await new Promise((_, reject) => itemSignal.addEventListener("abort", () => reject(new Error("aborted"))));
    });

    const recorded = recorder();
    const workflow = fanOut();

    workflow.nodes[1].data.config = { ...workflow.nodes[1].data.config, prompt: "fail" };
    workflow.nodes[2].data.config = { ...workflow.nodes[2].data.config, prompt: "slow" };
    await runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.events).toContainEqual({
      type: "node-error",
      nodeId: "a",
      error: "branch failed",
    });
    expect(recorded.events).toContainEqual({
      type: "node-error",
      nodeId: "b",
      error: "Stopped because another node failed.",
    });
    expect(recorded.statusOf("o")).toBeUndefined();
    expect(recorded.end()).toMatchObject({
      ok: false,
      error: "branch failed",
    });
  });
});

describe("retries and timeouts", () => {
  it("retries a failed node, then succeeds", async () => {
    vi.useFakeTimers();
    runClaude.mockRejectedValueOnce(new Error("flaky")).mockResolvedValueOnce({
      text: "ok",
      meta: {},
    });

    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "claude", { retries: 2 }), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    );
    const done = runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });

    await vi.advanceTimersByTimeAsync(1000);
    await done;
    vi.useRealTimers();
    expect(recorded.events).toContainEqual({
      type: "node-retry",
      nodeId: "c",
      attempt: 1,
      error: "flaky",
    });
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { o: "ok" },
    });
  });

  it("gives up after the last retry", async () => {
    vi.useFakeTimers();
    runClaude.mockRejectedValue(new Error("down"));

    const recorded = recorder();
    const workflow = makeWorkflow([node("t", "trigger"), node("c", "claude", { retries: 2 })], [edge("t", "c")]);
    const done = runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });

    await vi.advanceTimersByTimeAsync(1000 + 2000);
    await done;
    vi.useRealTimers();
    expect(runClaude).toHaveBeenCalledTimes(3);
    expect(recorded.end()).toMatchObject({
      ok: false,
      error: "down",
    });
  });

  it("stops an attempt that runs past the timeout", async () => {
    vi.useFakeTimers();
    runClaude.mockImplementation(
      ({ signal: itemSignal }: ClaudeCall) =>
        new Promise((_, reject) => itemSignal.addEventListener("abort", () => reject(new Error("aborted")))),
    );

    const recorded = recorder();
    const workflow = makeWorkflow([node("t", "trigger"), node("c", "claude", { timeoutSeconds: 2 })], [edge("t", "c")]);
    const done = runWorkflow({
      workflow,
      triggerInput: "x",
      report: recorded.emit,
      signal: signal(),
    });

    await vi.advanceTimersByTimeAsync(2000);
    await done;
    vi.useRealTimers();
    expect(recorded.end()).toMatchObject({
      ok: false,
      error: "Timed out after 2 seconds.",
    });
  });
});

describe("run once per item", () => {
  it("runs a node for each list item, keeps their order, and outputs a JSON list", async () => {
    runClaude.mockImplementation(async ({ prompt }: ClaudeCall) => {
      await new Promise((resolve) => setTimeout(resolve, prompt.includes("a") ? 15 : 1));
      return { text: prompt.toUpperCase(), meta: { model: "claude-opus-5-5", inputTokens: 2, outputTokens: 3 } };
    });

    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("s", "split", { mode: "lines" }),
        node("c", "claude", {
          forEach: true,
          prompt: "{{index}}:{{item}}",
        }),
        node("o", "output"),
      ],
      [edge("t", "s"), edge("s", "c"), edge("c", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "a\nb\nc",
      report: recorded.emit,
      signal: signal(),
    });
    expect(JSON.parse(recorded.end().outputs.o)).toEqual(["0:A", "1:B", "2:C"]);

    const end = recorded.events.find((event) => event.type === "node-end" && event.nodeId === "c");

    expect(end && "meta" in end && end.meta).toMatchObject({
      items: 3,
      inputTokens: 6,
      outputTokens: 9,
    });
  });

  it("puts JSON replies into the list as objects", async () => {
    runClaude.mockImplementation(async ({ prompt }: ClaudeCall) => ({ text: JSON.stringify({ p: prompt }), meta: {} }));
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "claude", {
          forEach: true,
          prompt: "{{item}}",
          outputFormat: "json",
          jsonSchema: '{"type":"object"}',
        }),
        node("o", "output"),
      ],
      [edge("t", "c"), edge("c", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: '["x", 2]',
      report: recorded.emit,
      signal: signal(),
    });
    expect(JSON.parse(recorded.end().outputs.o)).toEqual([{ p: "x" }, { p: "2" }]);
  });

  it("stops the other items when one fails, also when the node has an error branch", async () => {
    const started: string[] = [];
    const stopped: string[] = [];

    runClaude.mockImplementation(async ({ prompt, signal }: ClaudeCall) => {
      started.push(prompt);
      if (prompt === "bad") {
        throw new Error("item failed");
      }

      // The others take a while, unless they're stopped.
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 2000);
        signal.addEventListener("abort", () => {
          clearTimeout(timer);
          stopped.push(prompt);
          reject(new Error("stopped"));
        });
      });

      return { text: prompt, meta: {} };
    });

    const claude = node("c", "claude", {
      forEach: true,
      prompt: "{{item}}",
    });
    const recorded = recorder();
    const workflow = makeWorkflow(
      [node("t", "trigger"), { ...claude, data: { ...claude.data, errorBranch: true } }, node("handled", "output")],
      [edge("t", "c"), edge("c", "handled", "error")],
    );

    await runWorkflow({
      workflow,
      triggerInput: '["slow-1", "bad", "slow-2", "slow-3", "slow-4"]',
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().outputs.handled).toContain("item failed");
    await new Promise((resolve) => setTimeout(resolve, 50));

    // The items under way when "bad" failed were stopped, and the rest never began.
    expect(stopped.sort()).toEqual(["slow-1", "slow-2"]);
    expect(started).toEqual(["slow-1", "bad", "slow-2"]);
  });

  it("keeps the other items when one fails and the node goes on after a failure", async () => {
    runClaude.mockImplementation(async ({ prompt }: ClaudeCall) => {
      if (prompt === "bad") {
        throw new Error("item failed");
      }

      return { text: prompt, meta: {} };
    });

    const claude = node("c", "claude", {
      forEach: true,
      prompt: "{{item}}",
    });
    const recorded = recorder();

    await runWorkflow({
      workflow: makeWorkflow(
        [node("t", "trigger"), { ...claude, data: { ...claude.data, goOnAfterFailure: true } }, node("o", "output")],
        [edge("t", "c"), edge("c", "o")],
      ),
      triggerInput: '["a", "bad", "b", "c"]',
      report: recorded.emit,
      signal: signal(),
    });
    expect(JSON.parse(recorded.end().outputs.o)).toEqual(["a", "Failed: item failed", "b", "c"]);
    expect(recorded.events).toContainEqual(
      expect.objectContaining({
        type: "node-end",
        nodeId: "c",
        meta: expect.objectContaining({
          items: 4,
          failedItems: 1,
        }),
      }),
    );
  });

  it("explains when the input isn't a list", async () => {
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("tpl", "template", {
          forEach: true,
          template: "{{item}}",
        }),
      ],
      [edge("t", "tpl")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "plain",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end().error).toMatch(/needs a JSON list/);
  });
});

it("reports each node's input when it starts", async () => {
  const recorded = recorder();
  const workflow = makeWorkflow(
    [node("t", "trigger"), node("tpl", "template", { template: "<{{input}}>" }), node("o", "output")],
    [edge("t", "tpl"), edge("tpl", "o")],
  );

  await runWorkflow({
    workflow,
    triggerInput: "x".repeat(25_000),
    report: recorded.emit,
    signal: signal(),
  });

  const start = recorded.events.find((event) => event.type === "node-start" && event.nodeId === "o") as {
    input: string;
  };

  expect(start.input.startsWith("<xxx")).toBe(true);
  expect(start.input).toMatch(/… \(5002 more characters\)$/);
});

describe("model choice", () => {
  const modelsUsed = () => runClaude.mock.calls.map(([call]) => call.config.model);

  it("uses a node's own model, else the workflow's default, else the server's", async () => {
    const nodes = [
      node("t", "trigger"),
      node("own", "claude", { model: "claude-haiku-5-5" }),
      node("dflt", "claude", { model: "" }),
    ];

    const edges = [edge("t", "own"), edge("own", "dflt")];

    await runWorkflow({
      workflow: { ...makeWorkflow(nodes, edges), defaultModel: "claude-sonnet-5-5" },
      triggerInput: "x",
      report: recorder().emit,
      signal: signal(),
    });
    expect(modelsUsed()).toEqual(["claude-haiku-5-5", "claude-sonnet-5-5"]);

    runClaude.mockClear();
    await runWorkflow({
      workflow: makeWorkflow(nodes, edges),
      triggerInput: "x",
      report: recorder().emit,
      signal: signal(),
    });
    expect(modelsUsed()).toEqual(["claude-haiku-5-5", "claude-opus-5-5"]);
  });
});

describe("fallback model", () => {
  const overloaded = () => apiError(529, "overloaded_error", "Overloaded");

  it("runs the node on its fallback model when its model is overloaded", async () => {
    runClaude.mockImplementation(async ({ config, prompt }: ClaudeCall) => {
      if (config.model === "claude-opus-5-5") {
        throw overloaded();
      }

      return { text: `${config.model}:${prompt}`, meta: { model: config.model } };
    });

    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "claude", {
          model: "claude-opus-5-5",
          fallbackModel: "claude-sonnet-5-5",
        }),
        node("o", "output"),
      ],
      [edge("t", "c"), edge("c", "o")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "hi",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { o: "claude-sonnet-5-5:hi" },
    });
    expect(recorded.events).toContainEqual({
      type: "node-progress",
      nodeId: "c",
      text: expect.stringMatching(
        /^claude-opus-5-5 is unavailable \(.*Overloaded.*\); trying the fallback model, claude-sonnet-5-5\.$/,
      ),
    });

    const end = recorded.events.find((event) => event.type === "node-end" && event.nodeId === "c") as {
      meta: Record<string, unknown>;
    };

    expect(end.meta).toMatchObject({
      model: "claude-sonnet-5-5",
      fallbackFrom: "claude-opus-5-5",
    });
  });

  it("uses the fallback only after the node's own retries", async () => {
    runClaude.mockImplementation(async ({ config }: ClaudeCall) => {
      if (config.model === "claude-opus-5-5") {
        throw overloaded();
      }

      return { text: "ok", meta: {} };
    });

    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "claude", {
          model: "claude-opus-5-5",
          fallbackModel: "claude-haiku-5-5",
          retries: 1,
        }),
      ],
      [edge("t", "c")],
    );

    vi.useFakeTimers();
    const done = runWorkflow({
      workflow,
      triggerInput: "hi",
      report: recorded.emit,
      signal: signal(),
    });

    await vi.runAllTimersAsync();
    await done;
    vi.useRealTimers();
    expect(runClaude.mock.calls.map(([call]) => call.config.model)).toEqual([
      "claude-opus-5-5",
      "claude-opus-5-5",
      "claude-haiku-5-5",
    ]);
    expect(recorded.end()).toMatchObject({ ok: true });
  });

  it("doesn't switch models for errors another model would have too", async () => {
    runClaude.mockRejectedValue(apiError(401, "authentication_error", "invalid x-api-key"));
    const recorded = recorder();
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "claude", {
          model: "claude-opus-5-5",
          fallbackModel: "claude-sonnet-5-5",
        }),
      ],
      [edge("t", "c")],
    );

    await runWorkflow({
      workflow,
      triggerInput: "hi",
      report: recorded.emit,
      signal: signal(),
    });
    expect(runClaude).toHaveBeenCalledTimes(1);
    expect(recorded.end()).toMatchObject({ ok: false });
  });

  it("works for a node on the workflow's default model", async () => {
    runClaude.mockImplementation(async ({ config }: ClaudeCall) => {
      if (config.model === "claude-gone-1") {
        throw apiError(404, "not_found_error", "model: claude-gone-1");
      }

      return { text: config.model, meta: {} };
    });

    const recorded = recorder();
    const workflow = {
      ...makeWorkflow(
        [
          node("t", "trigger"),
          node("c", "claude", {
            model: "",
            fallbackModel: "claude-opus-5-5",
          }),
          node("o", "output"),
        ],
        [edge("t", "c"), edge("c", "o")],
      ),
      defaultModel: "claude-gone-1",
    };

    await runWorkflow({
      workflow,
      triggerInput: "hi",
      report: recorded.emit,
      signal: signal(),
    });
    expect(recorded.end()).toMatchObject({
      ok: true,
      outputs: { o: "claude-opus-5-5" },
    });
  });
});
