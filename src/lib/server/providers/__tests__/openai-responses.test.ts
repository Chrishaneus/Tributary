import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { ClaudeConfig } from "#lib/common/types";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

vi.mock("$app/env/private", () => env);

const { runClaude } = await import("#lib/server/claude/client.ts");
const { runAgent } = await import("#lib/server/agent/run-agent.ts");
const { fakeNetwork, reply } = await import("#lib/testing/social.ts");
const { eventStream, temporaryProviders } = await import("#lib/testing/providers.ts");

const net = fakeNetwork();
const save = temporaryProviders();
const RESPONSES = "POST https://api.openai.com/v1/responses";
const signal = () => new AbortController().signal;

beforeAll(() => {
  process.env.SECRET_TEST_OPENAI_KEY = "sk-test";
});
beforeEach(async () => {
  await save([
    {
      id: "openai",
      kind: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiKeySecret: "TEST_OPENAI_KEY",
      defaultModel: "gpt-6.2-sol",
    },
  ]);
});

const textDelta = (delta: string) => ({ type: "response.output_text.delta", delta });
const completed = (response: Record<string, unknown> = {}) => ({ type: "response.completed", response });

/** Runs a Claude node on OpenAI, and collects what it streams. */
async function ask(patch: Partial<ClaudeConfig>) {
  const thinking: string[] = [];
  const result = await runClaude({
    config: { ...NODE_DEFAULTS.claude.config, provider: "openai", model: "gpt-6.2-sol", ...patch },
    prompt: "Say hello",
    system: "Be brief.",
    onText: () => {},
    onThinking: (delta) => thinking.push(delta),
    signal: signal(),
  });

  return { ...result, thinking: thinking.join("") };
}

describe("OpenAI's Responses API", () => {
  it("sends the effort, streams the reasoning summary, and estimates the cost", async () => {
    net.routes[RESPONSES] = () =>
      eventStream([
        { type: "response.reasoning_summary_part.added", summary_index: 0 },
        { type: "response.reasoning_summary_text.delta", delta: "First." },
        { type: "response.reasoning_summary_part.added", summary_index: 1 },
        { type: "response.reasoning_summary_text.delta", delta: "Then." },
        textDelta("Hel"),
        textDelta("lo"),
        completed({
          model: "gpt-6.2-sol",
          usage: {
            input_tokens: 1000,
            input_tokens_details: { cached_tokens: 600, cache_write_tokens: 100 },
            output_tokens: 50,
          },
        }),
      ]);

    const result = await ask({
      effort: "max",
      showThinking: true,
    });

    expect(result).toMatchObject({
      text: "Hello",
      thinking: "First.\n\nThen.",
      meta: {
        model: "gpt-6.2-sol",
        stopReason: "end_turn",
        inputTokens: 300,
        cacheReadTokens: 600,
        cacheWriteTokens: 100,
        outputTokens: 50,
      },
    });
    expect(result.meta.estimatedCostUsd).toBeCloseTo((300 * 2 + 600 * 0.1 + 100 * 2.5 + 50 * 10) / 1e6, 10);
    expect(net.calls[0].headers.authorization).toBe("Bearer sk-test");
    expect(net.calls[0].json).toEqual({
      model: "gpt-6.2-sol",
      instructions: "Be brief.",
      input: [{ role: "user", content: "Say hello" }],
      stream: true,
      store: false,
      max_output_tokens: NODE_DEFAULTS.claude.config.maxTokens,
      reasoning: { effort: "max", summary: "auto" },
    });
  });

  it("lowers an effort the model doesn't take, and sends none to a model that takes none or isn't known", async () => {
    net.routes[RESPONSES] = () => eventStream([textDelta("ok"), completed()]);

    await ask({
      model: "gpt-5.5-2026-04-23",
      effort: "max",
    });
    await ask({
      model: "gpt-5.5-pro",
      effort: "low",
    });
    await ask({ model: "gpt-4.1" });
    await ask({ model: "gpt-99" });

    expect(net.calls.map((call) => (call.json as { reasoning?: unknown }).reasoning)).toEqual([
      { effort: "xhigh" },
      { effort: "medium" },
      undefined,
      undefined,
    ]);
  });

  it("asks for JSON matching the schema", async () => {
    net.routes[RESPONSES] = () => eventStream([textDelta('{"urgency":"urgent"}'), completed()]);
    const schema = {
      type: "object",
      properties: { urgency: { type: "string", enum: ["urgent", "routine"] } },
      required: ["urgency"],
      additionalProperties: false,
    };

    const result = await ask({
      outputFormat: "json",
      jsonSchema: JSON.stringify(schema),
    });

    expect(JSON.parse(result.text)).toEqual({ urgency: "urgent" });
    expect(net.calls[0].json).toMatchObject({
      text: { format: { type: "json_schema", name: "output", schema, strict: true } },
    });
  });

  it("runs the Agent's tools, sending the model's reasoning back with their results", async () => {
    const reasoning = { type: "reasoning", id: "rs_1", summary: [], encrypted_content: "sealed" };
    const call = {
      type: "function_call",
      id: "fc_1",
      call_id: "call_1",
      name: "http_request",
      arguments: '{"url":"https://example.com/data"}',
    };
    const usage = { input_tokens: 200_000, output_tokens: 1000 };
    let turn = 0;

    net.routes[RESPONSES] = () =>
      ++turn === 1
        ? eventStream([
            { type: "response.output_item.done", item: reasoning },
            { type: "response.output_item.done", item: call },
            completed({ usage }),
          ])
        : eventStream([textDelta("It says 42."), completed({ usage })]);
    net.routes["GET https://example.com/data"] = () => new Response("answer: 42");

    const result = await runAgent({
      config: { ...NODE_DEFAULTS.agent.config, provider: "openai", model: "gpt-6.2-sol", httpTool: true },
      task: "Read it",
      system: "",
      context: { signal: signal(), policy: { blockPrivate: false, allowedHosts: [] } },
      callbacks: {
        onText: () => {},
        onProgress: () => {},
      },
    });

    expect(result.text).toBe("It says 42.");
    expect(result.meta).toMatchObject({
      turns: 2,
      inputTokens: 400_000,
      outputTokens: 2000,
    });
    // Each request is under the long-prompt limit, though together they're over it.
    expect(result.meta?.estimatedCostUsd).toBeCloseTo(0.4 * 2 + 0.002 * 10);

    const [first, second] = net.calls.filter((call) => call.url.endsWith("/responses")).map((call) => call.json) as {
      input: unknown[];
      tools: unknown[];
    }[];

    expect(first.tools).toEqual([
      expect.objectContaining({
        type: "function",
        name: "http_request",
        strict: false,
      }),
    ]);
    expect(second.input).toEqual([
      { role: "user", content: "Read it" },
      reasoning,
      call,
      { type: "function_call_output", call_id: "call_1", output: expect.stringContaining("answer: 42") },
    ]);
  });

  it("says when an answer was cut off, declined, failed or broken off", async () => {
    const incomplete = (reason: string) => ({
      type: "response.incomplete",
      response: { incomplete_details: { reason } },
    });

    net.routes[RESPONSES] = () => eventStream([textDelta("Half"), incomplete("max_output_tokens")]);
    expect((await ask({})).meta).toMatchObject({
      stopReason: "max_tokens",
      truncated: true,
    });

    net.routes[RESPONSES] = () =>
      eventStream([{ type: "response.refusal.delta", delta: "I can't help with that." }, completed()]);
    expect(await ask({})).toMatchObject({
      text: "I can't help with that.",
      meta: { stopReason: "refusal" },
    });

    net.routes[RESPONSES] = () =>
      eventStream([{ type: "response.failed", response: { error: { message: "Server overloaded" } } }]);
    await expect(ask({})).rejects.toThrow("openai: Server overloaded");

    net.routes[RESPONSES] = () => eventStream([incomplete("reasoning_deadline_exceeded")]);
    await expect(ask({})).rejects.toThrow("stopped before the answer was complete (reasoning_deadline_exceeded)");

    net.routes[RESPONSES] = () => eventStream([textDelta("Half")]);
    await expect(ask({})).rejects.toThrow("reply ended before it was complete");

    net.routes[RESPONSES] = () => reply({ error: { message: "No such model" } }, 404);
    await expect(ask({})).rejects.toThrow("openai refused the request (404): No such model");
  });

  it("keeps the search models on Chat Completions, the only API they answer through", async () => {
    net.routes["POST https://api.openai.com/v1/chat/completions"] = () =>
      eventStream([{ choices: [{ delta: { content: "Found" }, finish_reason: "stop" }] }, "[DONE]"]);

    expect((await ask({ model: "gpt-4o-search-preview" })).text).toBe("Found");
    expect(net.calls[0].json).toHaveProperty("max_completion_tokens");
  });
});
