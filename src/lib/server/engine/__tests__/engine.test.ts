import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SplitConfig } from "#lib/shared/types.ts";
import { runWorkflow } from "#lib/server/engine/run-workflow.ts";
import { renderTemplate } from "#lib/server/engine/template.ts";
import { filterItems, mergeInputs, pickJson, splitItems } from "#lib/server/nodes/data.ts";
import { edge, node, recorder, workflow } from "#lib/testing/workflow-builders.ts";

// Claude calls are replaced with a fake that echoes the prompt, so tests cost nothing.
const runClaude = vi.hoisted(() => vi.fn());
vi.mock("#lib/server/claude/client.ts", () => ({
  runClaude,
  describeClaudeError: (err: unknown) => (err instanceof Error ? err.message : String(err)),
}));

beforeEach(() => {
  runClaude.mockReset();
  runClaude.mockImplementation(async (_cfg, prompt: string, _system, onText: (t: string) => void) => {
    onText(`echo:${prompt}`);
    return { text: `echo:${prompt}`, meta: { outputTokens: 1 } };
  });
});

const signal = () => new AbortController().signal;

describe("renderTemplate", () => {
  const outputs = new Map([["a", "alpha"]]);

  it("fills {{input}} and {{node.<id>}}", () => {
    expect(renderTemplate("in={{input}} a={{ node.a }}", "x", outputs)).toBe("in=x a=alpha");
  });

  it("replaces unknown node ids with an empty string", () => {
    expect(renderTemplate("[{{node.missing}}]", "", outputs)).toBe("[]");
  });

  it("leaves other braces alone", () => {
    expect(renderTemplate("{{other}} {x}", "", outputs)).toBe("{{other}} {x}");
  });
});

describe("runWorkflow", () => {
  it("runs nodes in dependency order and passes outputs along", async () => {
    const r = recorder();
    const wf = workflow(
      [node("out", "output"), node("tpl", "template", { template: "<{{input}}>" }), node("t", "trigger")],
      [edge("t", "tpl"), edge("tpl", "out")],
    );
    await runWorkflow(wf, "hello", r.emit, signal());
    const starts = r.events.filter((e) => e.type === "node-start").map((e) => ("nodeId" in e ? e.nodeId : ""));
    expect(starts).toEqual(["t", "tpl", "out"]);
    expect(r.end()).toMatchObject({ ok: true, outputs: { out: "<hello>" } });
  });

  it("uses the trigger's sample input when no input is given", async () => {
    const r = recorder();
    await runWorkflow(
      workflow([node("t", "trigger", { sampleInput: "sample" }), node("o", "output")], [edge("t", "o")]),
      "",
      r.emit,
      signal(),
    );
    expect(r.end().outputs).toEqual({ o: "sample" });
  });

  it("joins multiple inputs with blank lines", async () => {
    const r = recorder();
    const wf = workflow(
      [node("a", "trigger", { sampleInput: "A" }), node("b", "trigger", { sampleInput: "B" }), node("o", "output")],
      [edge("a", "o"), edge("b", "o")],
    );
    await runWorkflow(wf, undefined, r.emit, signal());
    expect(r.end().outputs.o).toBe("A\n\nB");
  });

  it("takes only the matching branch of an If node and skips the other", async () => {
    const r = recorder();
    const wf = workflow(
      [
        node("t", "trigger"),
        node("if", "condition", { mode: "contains", value: "urgent" }),
        node("yes", "output"),
        node("no", "output"),
      ],
      [edge("t", "if"), edge("if", "yes", "true"), edge("if", "no", "false")],
    );
    await runWorkflow(wf, "This is URGENT", r.emit, signal());
    expect(r.statusOf("yes")).toBe("node-end");
    expect(r.statusOf("no")).toBe("node-skip");
  });

  it("skips everything downstream of a skipped node", async () => {
    const r = recorder();
    const wf = workflow(
      [
        node("t", "trigger"),
        node("if", "condition", { mode: "equals", value: "yes" }),
        node("tpl", "template"),
        node("o", "output"),
      ],
      [edge("t", "if"), edge("if", "tpl", "true"), edge("tpl", "o")],
    );
    await runWorkflow(wf, "no", r.emit, signal());
    expect(r.statusOf("tpl")).toBe("node-skip");
    expect(r.statusOf("o")).toBe("node-skip");
    expect(r.end().ok).toBe(true);
  });

  it.each([
    ["contains", "BC", false, "abc", true],
    ["contains", "BC", true, "abc", false],
    ["equals", " abc ", false, "ABC", true],
    ["regex", "^a.c$", false, "ABC", true],
  ] as const)("If %s %j (case sensitive: %s) on %j is %s", async (mode, value, caseSensitive, input, expected) => {
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("if", "condition", { mode, value, caseSensitive }), node("o", "output")],
      [edge("t", "if"), edge("if", "o", "true")],
    );
    await runWorkflow(wf, input, r.emit, signal());
    expect(r.statusOf("o")).toBe(expected ? "node-end" : "node-skip");
  });

  it("refuses to run a workflow with a loop", async () => {
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("a", "template"), node("b", "template")],
      [edge("t", "a"), edge("a", "b"), edge("b", "a")],
    );
    await runWorkflow(wf, "x", r.emit, signal());
    expect(r.end()).toMatchObject({ ok: false });
    expect(r.end().error).toMatch(/loop/);
    expect(r.events.some((e) => e.type === "node-start")).toBe(false);
  });

  it("sends the rendered prompt and system prompt to Claude and streams its text", async () => {
    const r = recorder();
    const wf = workflow(
      [
        node("t", "trigger"),
        node("c", "claude", { prompt: "Say {{input}}", system: "Be {{node.t}}" }),
        node("o", "output"),
      ],
      [edge("t", "c"), edge("c", "o")],
    );
    await runWorkflow(wf, "hi", r.emit, signal());
    expect(runClaude).toHaveBeenCalledOnce();
    expect(runClaude.mock.calls[0][1]).toBe("Say hi");
    expect(runClaude.mock.calls[0][2]).toBe("Be hi");
    expect(r.events).toContainEqual({ type: "node-delta", nodeId: "c", text: "echo:Say hi" });
    expect(r.end().outputs.o).toBe("echo:Say hi");
  });

  it("stops at the first failing node and reports the error", async () => {
    runClaude.mockRejectedValueOnce(new Error("boom"));
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("c", "claude"), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    );
    await runWorkflow(wf, "hi", r.emit, signal());
    expect(r.events).toContainEqual({ type: "node-error", nodeId: "c", error: "boom" });
    expect(r.statusOf("o")).toBeUndefined();
    expect(r.end()).toMatchObject({ ok: false, error: "boom" });
  });

  it("rejects an empty Claude prompt without calling Claude", async () => {
    const r = recorder();
    const wf = workflow([node("t", "trigger"), node("c", "claude", { prompt: "{{input}}" })], [edge("t", "c")]);
    await runWorkflow(wf, "", r.emit, signal());
    expect(runClaude).not.toHaveBeenCalled();
    expect(r.end().error).toMatch(/prompt is empty/);
  });

  it("stops before the next node once the run is cancelled", async () => {
    const controller = new AbortController();
    runClaude.mockImplementationOnce(async () => {
      controller.abort();
      return { text: "done", meta: {} };
    });
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("c", "claude"), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    );
    await runWorkflow(wf, "hi", r.emit, controller.signal);
    expect(r.statusOf("o")).toBeUndefined();
    expect(r.end()).toMatchObject({ ok: false, error: "Run cancelled." });
  });

  describe("HTTP node", () => {
    it("fetches the rendered URL and returns the body", async () => {
      const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("page body", { status: 200 }));
      const r = recorder();
      const wf = workflow(
        [node("t", "trigger"), node("h", "http", { url: "{{input}}/x" }), node("o", "output")],
        [edge("t", "h"), edge("h", "o")],
      );
      await runWorkflow(wf, "https://example.test", r.emit, signal());
      expect(String(fetchMock.mock.calls[0][0])).toBe("https://example.test/x");
      expect(r.end().outputs.o).toBe("page body");
      fetchMock.mockRestore();
    });

    it("rejects URLs that aren't http or https", async () => {
      const r = recorder();
      const wf = workflow([node("t", "trigger"), node("h", "http", { url: "file:///etc/passwd" })], [edge("t", "h")]);
      await runWorkflow(wf, "", r.emit, signal());
      expect(r.end().error).toMatch(/must start with http/);
    });

    it("sends secrets to the service but never shows them in events", async () => {
      process.env.SECRET_API_KEY = "s3cret-value";
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(new Response("nope", { status: 500, statusText: "Boom" }));
      const r = recorder();
      const wf = workflow(
        [
          node("t", "trigger"),
          node("h", "http", {
            url: "https://api.test/?key={{secret.API_KEY}}",
            headers: '{"X-Key": "{{secret.API_KEY}}"}',
          }),
        ],
        [edge("t", "h")],
      );
      await runWorkflow(wf, "", r.emit, signal());
      expect(String(fetchMock.mock.calls[0][0])).toBe("https://api.test/?key=s3cret-value");
      expect((fetchMock.mock.calls[0][1]!.headers as Record<string, string>)["X-Key"]).toBe("s3cret-value");
      expect(JSON.stringify(r.events)).not.toContain("s3cret-value");
      delete process.env.SECRET_API_KEY;
      fetchMock.mockRestore();
    });

    it("reports non-2xx responses as errors", async () => {
      const fetchMock = vi
        .spyOn(globalThis, "fetch")
        .mockResolvedValue(new Response("nope", { status: 404, statusText: "Not Found" }));
      const r = recorder();
      const wf = workflow([node("t", "trigger"), node("h", "http", { url: "https://example.test" })], [edge("t", "h")]);
      await runWorkflow(wf, "", r.emit, signal());
      expect(r.end().error).toMatch(/HTTP 404/);
      fetchMock.mockRestore();
    });
  });
});

describe("runWorkflow validation", () => {
  it("refuses to start when the workflow has errors, and returns the problems", async () => {
    const r = recorder();
    const wf = workflow([node("t", "trigger"), node("o", "output")], []);
    await runWorkflow(wf, "x", r.emit, signal());
    expect(r.events.some((e) => e.type === "node-start")).toBe(false);
    expect(r.end().ok).toBe(false);
    expect(r.end().issues).toContainEqual(expect.objectContaining({ nodeId: "o", severity: "error" }));
  });
});

describe("JSON output and JSON field conditions", () => {
  it("branches on a field of Claude's JSON reply", async () => {
    runClaude.mockResolvedValueOnce({ text: '{"urgency":"urgent","meta":{"tier":"gold"}}', meta: {} });
    const r = recorder();
    const wf = workflow(
      [
        node("t", "trigger"),
        node("c", "claude", { outputFormat: "json", jsonSchema: '{"type":"object"}' }),
        node("if", "condition", { mode: "field", field: "meta.tier", value: "GOLD" }),
        node("yes", "output"),
        node("no", "output"),
      ],
      [edge("t", "c"), edge("c", "if"), edge("if", "yes", "true"), edge("if", "no", "false")],
    );
    await runWorkflow(wf, "x", r.emit, signal());
    expect(r.statusOf("yes")).toBe("node-end");
    expect(r.statusOf("no")).toBe("node-skip");
  });

  it("explains when the input to a JSON field condition isn't JSON", async () => {
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("if", "condition", { mode: "field", field: "a", value: "b" }), node("o", "output")],
      [edge("t", "if"), edge("if", "o", "true")],
    );
    await runWorkflow(wf, "plain text", r.emit, signal());
    expect(r.end().error).toMatch(/not JSON/);
  });
});

it("streams Claude's thinking summary as node-thinking events", async () => {
  runClaude.mockImplementationOnce(async (_c, _p, _s, onText, _signal, onThinking) => {
    onThinking("pondering");
    onText("answer");
    return { text: "answer", meta: {} };
  });
  const r = recorder();
  await runWorkflow(
    workflow([node("t", "trigger"), node("c", "claude", { showThinking: true })], [edge("t", "c")]),
    "x",
    r.emit,
    signal(),
  );
  expect(r.events).toContainEqual({ type: "node-thinking", nodeId: "c", text: "pondering" });
});

describe("parallel branches", () => {
  const fanOut = () =>
    workflow(
      [node("t", "trigger"), node("a", "claude"), node("b", "claude"), node("o", "output")],
      [edge("t", "a"), edge("t", "b"), edge("a", "o"), edge("b", "o")],
    );

  it("runs independent branches at the same time and waits for both before joining", async () => {
    const order: string[] = [];
    runClaude.mockImplementation(async (cfg, prompt: string) => {
      order.push(`start ${prompt}`);
      await new Promise((r) => setTimeout(r, 20));
      order.push(`end ${prompt}`);
      return { text: prompt.toUpperCase(), meta: {} };
    });
    const r = recorder();
    const wf = fanOut();
    wf.nodes[1].data.config = { ...wf.nodes[1].data.config, prompt: "a" };
    wf.nodes[2].data.config = { ...wf.nodes[2].data.config, prompt: "b" };
    await runWorkflow(wf, "x", r.emit, signal());
    expect(order.slice(0, 2)).toEqual(["start a", "start b"]);
    expect(r.end()).toMatchObject({ ok: true, outputs: { o: "A\n\nB" } });
  });

  it("cancels the other branch when one fails", async () => {
    runClaude.mockImplementation(async (cfg, prompt: string, _s, _t, sig: AbortSignal) => {
      if (prompt === "fail") throw new Error("branch failed");
      await new Promise((_, reject) => sig.addEventListener("abort", () => reject(new Error("aborted"))));
    });
    const r = recorder();
    const wf = fanOut();
    wf.nodes[1].data.config = { ...wf.nodes[1].data.config, prompt: "fail" };
    wf.nodes[2].data.config = { ...wf.nodes[2].data.config, prompt: "slow" };
    await runWorkflow(wf, "x", r.emit, signal());
    expect(r.events).toContainEqual({ type: "node-error", nodeId: "a", error: "branch failed" });
    expect(r.events).toContainEqual({ type: "node-error", nodeId: "b", error: "Stopped because another node failed." });
    expect(r.statusOf("o")).toBeUndefined();
    expect(r.end()).toMatchObject({ ok: false, error: "branch failed" });
  });
});

describe("retries and timeouts", () => {
  it("retries a failed node, then succeeds", async () => {
    vi.useFakeTimers();
    runClaude.mockRejectedValueOnce(new Error("flaky")).mockResolvedValueOnce({ text: "ok", meta: {} });
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("c", "claude", { retries: 2 }), node("o", "output")],
      [edge("t", "c"), edge("c", "o")],
    );
    const done = runWorkflow(wf, "x", r.emit, signal());
    await vi.advanceTimersByTimeAsync(1000);
    await done;
    vi.useRealTimers();
    expect(r.events).toContainEqual({ type: "node-retry", nodeId: "c", attempt: 1, error: "flaky" });
    expect(r.end()).toMatchObject({ ok: true, outputs: { o: "ok" } });
  });

  it("gives up after the last retry", async () => {
    vi.useFakeTimers();
    runClaude.mockRejectedValue(new Error("down"));
    const r = recorder();
    const wf = workflow([node("t", "trigger"), node("c", "claude", { retries: 2 })], [edge("t", "c")]);
    const done = runWorkflow(wf, "x", r.emit, signal());
    await vi.advanceTimersByTimeAsync(1000 + 2000);
    await done;
    vi.useRealTimers();
    expect(runClaude).toHaveBeenCalledTimes(3);
    expect(r.end()).toMatchObject({ ok: false, error: "down" });
  });

  it("stops an attempt that runs past the timeout", async () => {
    vi.useFakeTimers();
    runClaude.mockImplementation(
      (_c, _p, _s, _t, sig: AbortSignal) =>
        new Promise((_, reject) => sig.addEventListener("abort", () => reject(new Error("aborted")))),
    );
    const r = recorder();
    const wf = workflow([node("t", "trigger"), node("c", "claude", { timeoutSeconds: 2 })], [edge("t", "c")]);
    const done = runWorkflow(wf, "x", r.emit, signal());
    await vi.advanceTimersByTimeAsync(2000);
    await done;
    vi.useRealTimers();
    expect(r.end()).toMatchObject({ ok: false, error: "Timed out after 2 seconds." });
  });
});

describe("Split and JSON nodes", () => {
  it.each([
    [{ mode: "lines", separator: "" }, "a\n\n b \r\nc", ["a", "b", "c"]],
    [{ mode: "separator", separator: ";" }, "x; y;;z", ["x", "y", "z"]],
    [{ mode: "json", separator: "" }, '[1, {"a": 2}]', [1, { a: 2 }]],
  ] as const)("splits %j", (config, input, expected) => {
    expect(JSON.parse(splitItems(config as SplitConfig, input).output)).toEqual(expected);
  });

  it("rejects JSON that isn't a list", () => {
    expect(() => splitItems({ mode: "json", separator: "" }, '{"a":1}')).toThrow(/not a list/);
  });

  it("picks fields from JSON", () => {
    const input = '{"items": [{"title": "First"}], "count": 2}';
    expect(pickJson({ path: "items.0.title", pretty: false }, input).output).toBe("First");
    expect(pickJson({ path: "count", pretty: false }, input).output).toBe("2");
    expect(pickJson({ path: "items", pretty: false }, input).output).toBe('[{"title":"First"}]');
    expect(() => pickJson({ path: "nope", pretty: false }, input)).toThrow(/no field "nope"/);
  });
});

describe("run once per item", () => {
  it("runs a node for each list item, keeps their order, and outputs a JSON list", async () => {
    runClaude.mockImplementation(async (_c, prompt: string) => {
      await new Promise((r) => setTimeout(r, prompt.includes("a") ? 15 : 1));
      return { text: prompt.toUpperCase(), meta: { model: "claude-opus-5-5", inputTokens: 2, outputTokens: 3 } };
    });
    const r = recorder();
    const wf = workflow(
      [
        node("t", "trigger"),
        node("s", "split", { mode: "lines" }),
        node("c", "claude", { forEach: true, prompt: "{{index}}:{{item}}" }),
        node("o", "output"),
      ],
      [edge("t", "s"), edge("s", "c"), edge("c", "o")],
    );
    await runWorkflow(wf, "a\nb\nc", r.emit, signal());
    expect(JSON.parse(r.end().outputs.o)).toEqual(["0:A", "1:B", "2:C"]);
    const end = r.events.find((e) => e.type === "node-end" && e.nodeId === "c");
    expect(end && "meta" in end && end.meta).toMatchObject({ items: 3, inputTokens: 6, outputTokens: 9 });
  });

  it("puts JSON replies into the list as objects", async () => {
    runClaude.mockImplementation(async (_c, prompt: string) => ({ text: JSON.stringify({ p: prompt }), meta: {} }));
    const r = recorder();
    const wf = workflow(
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
    await runWorkflow(wf, '["x", 2]', r.emit, signal());
    expect(JSON.parse(r.end().outputs.o)).toEqual([{ p: "x" }, { p: "2" }]);
  });

  it("explains when the input isn't a list", async () => {
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("tpl", "template", { forEach: true, template: "{{item}}" })],
      [edge("t", "tpl")],
    );
    await runWorkflow(wf, "plain", r.emit, signal());
    expect(r.end().error).toMatch(/needs a JSON list/);
  });

  it("leaves {{item}} alone outside per-item mode", () => {
    expect(renderTemplate("{{item}}/{{index}}", "", new Map())).toBe("{{item}}/{{index}}");
  });
});

it("reports each node's input when it starts", async () => {
  const r = recorder();
  const wf = workflow(
    [node("t", "trigger"), node("tpl", "template", { template: "<{{input}}>" }), node("o", "output")],
    [edge("t", "tpl"), edge("tpl", "o")],
  );
  await runWorkflow(wf, "x".repeat(25_000), r.emit, signal());
  const start = r.events.find((e) => e.type === "node-start" && e.nodeId === "o") as { input: string };
  expect(start.input.startsWith("<xxx")).toBe(true);
  expect(start.input).toMatch(/… \(5002 more characters\)$/);
});

it("converts HTML responses to text when asked", async () => {
  const fetchMock = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(
      new Response("<html><title>T</title><p>Body</p></html>", { headers: { "content-type": "text/html" } }),
    );
  const r = recorder();
  const wf = workflow(
    [node("t", "trigger"), node("h", "http", { url: "https://x.test", extractText: true }), node("o", "output")],
    [edge("t", "h"), edge("h", "o")],
  );
  await runWorkflow(wf, "", r.emit, signal());
  expect(r.end().outputs.o).toBe("T\n\nBody");
  fetchMock.mockRestore();
});

it("marks HTTP responses that were too long as cut", async () => {
  const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("x".repeat(600_000)));
  const r = recorder();
  await runWorkflow(
    workflow([node("t", "trigger"), node("h", "http", { url: "https://x.test" })], [edge("t", "h")]),
    "",
    r.emit,
    signal(),
  );
  const end = r.events.find((e) => e.type === "node-end" && e.nodeId === "h") as unknown as {
    output: string;
    meta: Record<string, unknown>;
  };
  expect(end.output).toHaveLength(500_000);
  expect(end.meta).toMatchObject({ truncated: true, receivedChars: 600_000, keptChars: 500_000 });
  fetchMock.mockRestore();
});

describe("Wait node", () => {
  it("passes its input on after the wait", async () => {
    vi.useFakeTimers();
    const r = recorder();
    const wf = workflow(
      [node("t", "trigger"), node("w", "wait", { seconds: 3 }), node("o", "output")],
      [edge("t", "w"), edge("w", "o")],
    );
    const done = runWorkflow(wf, "later", r.emit, signal());
    await vi.advanceTimersByTimeAsync(2999);
    expect(r.statusOf("o")).toBeUndefined();
    await vi.advanceTimersByTimeAsync(1);
    await done;
    vi.useRealTimers();
    expect(r.end()).toMatchObject({ ok: true, outputs: { o: "later" } });
  });

  it("stops waiting when the run is cancelled", async () => {
    const controller = new AbortController();
    const r = recorder();
    const wf = workflow([node("t", "trigger"), node("w", "wait", { seconds: 3600 })], [edge("t", "w")]);
    const done = runWorkflow(wf, "x", r.emit, controller.signal);
    setTimeout(() => controller.abort(), 20);
    await done;
    expect(r.end()).toMatchObject({ ok: false, error: "Run cancelled." });
  });
});

describe("Merge node", () => {
  const inputs = [
    { nodeId: "a", label: "Summary", output: "short text" },
    { nodeId: "b", label: "Data", output: '{"count": 2}' },
    { nodeId: "c", label: "Summary", output: "again" },
  ];

  it("combines inputs into an object by node name, keeping JSON as JSON", () => {
    expect(JSON.parse(mergeInputs({ mode: "object", separator: "" }, inputs).output)).toEqual({
      Summary: "short text",
      Data: { count: 2 },
      "Summary (2)": "again",
    });
  });

  it("combines inputs into a list, or joins them as text", () => {
    expect(JSON.parse(mergeInputs({ mode: "list", separator: "" }, inputs).output)).toEqual([
      "short text",
      { count: 2 },
      "again",
    ]);
    expect(mergeInputs({ mode: "text", separator: " | " }, inputs).output).toBe('short text | {"count": 2} | again');
  });

  it("waits for both branches and merges them in a run", async () => {
    const r = recorder();
    const wf = workflow(
      [
        node("t", "trigger"),
        node("a", "template", { template: "A:{{input}}" }),
        node("b", "template", { template: "B:{{input}}" }),
        node("m", "merge", { mode: "object" }),
        node("o", "output"),
      ],
      [edge("t", "a"), edge("t", "b"), edge("a", "m"), edge("b", "m"), edge("m", "o")],
    );
    await runWorkflow(wf, "x", r.emit, signal());
    expect(JSON.parse(r.end().outputs.o)).toEqual({ a: "A:x", b: "B:x" });
  });
});

describe("Filter node", () => {
  const base = { mode: "contains", value: "bug", field: "", caseSensitive: false, keep: "matching" } as const;

  it("keeps text items that match, or the ones that don't", () => {
    const input = JSON.stringify(["Fix BUG in login", "Add feature", "bug: crash"]);
    expect(JSON.parse(filterItems(base, input).output)).toEqual(["Fix BUG in login", "bug: crash"]);
    expect(JSON.parse(filterItems({ ...base, keep: "non-matching" }, input).output)).toEqual(["Add feature"]);
    expect(filterItems(base, input).meta).toEqual({ kept: 2, total: 3 });
  });

  it("filters objects by a JSON field, such as issues by author", () => {
    const issues = JSON.stringify([
      { number: 1, author: "ann" },
      { number: 2, author: "bo" },
      { number: 3, author: "ann" },
    ]);
    const kept = JSON.parse(filterItems({ ...base, mode: "field", field: "author", value: "ann" }, issues).output);
    expect(kept.map((i: { number: number }) => i.number)).toEqual([1, 3]);
  });

  it("explains when the input isn't a list", () => {
    expect(() => filterItems(base, "plain")).toThrow(/needs a JSON list/);
    expect(() => filterItems(base, '{"a":1}')).toThrow(/not a single value/);
  });
});
