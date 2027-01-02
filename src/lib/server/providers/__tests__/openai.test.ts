import { NODE_DEFAULTS } from "#lib/common/constants";
import type { AgentConfig, ClaudeConfig } from "#lib/common/types";
import {
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

vi.mock("$app/env/private", () => env);

const { runClaude } = await import("#lib/server/claude/client.ts");
const { runAgent } = await import("#lib/server/agent/run-agent.ts");
const { listModelsFor } = await import("#lib/server/providers/models.ts");
const { resolveProvider } = await import("#lib/server/providers/resolve.ts");
const { isModelUnavailable } = await import("#lib/server/claude/errors.ts");
const { fakeNetwork, reply } = await import("#lib/testing/social.ts");
const { eventStream, temporaryProviders } = await import("#lib/testing/providers.ts");

const net = fakeNetwork();
const save = temporaryProviders();
const CHAT = "POST http://localhost:11434/v1/chat/completions";
const signal = () => new AbortController().signal;
const claude = (patch: Partial<ClaudeConfig>): ClaudeConfig => ({
  ...NODE_DEFAULTS.claude.config,
  provider: "ollama",
  ...patch,
});

beforeAll(() => {
  process.env.SECRET_TEST_OPENAI_KEY = "sk-test";
});
beforeEach(async () => {
  await save([
    { id: "ollama", kind: "openai", baseUrl: "http://localhost:11434/v1", defaultModel: "llama3.3" },
    {
      id: "openai",
      kind: "openai",
      baseUrl: "https://api.openai.com/v1",
      apiKeySecret: "TEST_OPENAI_KEY",
      defaultModel: "gpt-5",
    },
  ]);
});

const chunk = (
  delta: Record<string, unknown>,
  finish: string | null = null,
) => ({
  model: "llama3.3",
  choices: [{ index: 0, delta, finish_reason: finish }],
});

describe("OpenAI-compatible providers", () => {
  it("streams a Claude node's answer from a local server, with the provider's default model", async () => {
    net.routes[CHAT] = () =>
      eventStream([
        chunk({ content: "Hel" }),
        chunk({ content: "lo" }, "stop"),
        { model: "llama3.3", choices: [], usage: { prompt_tokens: 12, completion_tokens: 3 } },
        "[DONE]",
      ]);
    const deltas: string[] = [];
    const result = await runClaude({
      config: claude({ model: "llama3.3" }),
      prompt: "Say hello",
      system: "Be brief.",
      onText: (delta) => deltas.push(delta),
      signal: signal(),
    });

    expect(deltas).toEqual(["Hel", "lo"]);
    expect(result).toMatchObject({
      text: "Hello",
      meta: { model: "llama3.3", provider: "ollama", providerKind: "openai", inputTokens: 12, outputTokens: 3 },
    });
    expect(net.calls[0].json).toMatchObject({
      model: "llama3.3",
      messages: [
        { role: "system", content: "Be brief." },
        { role: "user", content: "Say hello" },
      ],
      stream: true,
      max_tokens: NODE_DEFAULTS.claude.config.maxTokens,
    });

    // Other servers differ in whether they take an effort, and in what they charge.
    expect(net.calls[0].json).not.toHaveProperty("reasoning_effort");
    expect(result.meta).not.toHaveProperty("estimatedCostUsd");
    expect(net.calls[0].headers.authorization).toBeUndefined();
  });

  it("fails when the reply breaks off, but not when a server only says it's done", async () => {
    const ask = () =>
      runClaude({
        config: claude({ model: "llama3.3" }),
        prompt: "q",
        system: "",
        onText: () => {},
        signal: signal(),
      });

    net.routes[CHAT] = () => eventStream([chunk({ content: "The answer is" })]);
    await expect(ask()).rejects.toThrow("reply ended before it was complete");
    net.routes[CHAT] = () => eventStream([chunk({ content: "42" }), "[DONE]"]);
    await expect(ask()).resolves.toMatchObject({ text: "42" });
  });

  it("runs the Agent's tools as function calls, and sends their results back", async () => {
    let turn = 0;

    net.routes[CHAT] = () =>
      ++turn === 1
        ? eventStream([
            chunk({
              tool_calls: [{ index: 0, id: "call_1", function: { name: "http_request", arguments: '{"url":' } }],
            }),
            chunk({ tool_calls: [{ index: 0, function: { arguments: '"https://example.com/data"}' } }] }, "tool_calls"),
            "[DONE]",
          ])
        : eventStream([chunk({ content: "The data says 42." }, "stop"), "[DONE]"]);

    net.routes["GET https://example.com/data"] = () => new Response("answer: 42");
    const config: AgentConfig = {
      ...NODE_DEFAULTS.agent.config,
      provider: "ollama",
      model: "llama3.3",
      httpTool: true,
    };

    const progress: string[] = [];
    const result = await runAgent({
      config,
      task: "What does the data say?",
      system: "",
      context: { signal: signal(), policy: { blockPrivate: false, allowedHosts: [] } },
      callbacks: {
        onText: () => {},
        onProgress: (line) => progress.push(line),
      },
    });

    expect(result.text).toBe("The data says 42.");
    expect(progress).toEqual(["http_request https://example.com/data"]);
    expect(result.meta).toMatchObject({
      turns: 2,
      toolCalls: [{ name: "http_request", ok: true }],
    });

    const second = net.calls.filter((call) => call.url.endsWith("/chat/completions"))[1].json as {
      messages: unknown[];
      tools: unknown[];
    };

    expect(second.tools).toEqual([
      expect.objectContaining({
        type: "function",
        function: expect.objectContaining({ name: "http_request" }),
      }),
    ]);
    expect(second.messages.slice(-2)).toEqual([
      {
        role: "assistant",
        content: null,
        tool_calls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "http_request", arguments: '{"url":"https://example.com/data"}' },
          },
        ],
      },
      { role: "tool", tool_call_id: "call_1", content: expect.stringContaining("answer: 42") },
    ]);
  });

  it("lists the server's chat models, leaving out embedding and speech models", async () => {
    net.routes["GET https://api.openai.com/v1/models"] = () =>
      reply({
        data: [
          { id: "gpt-5" },
          { id: "text-embedding-3-small" },
          { id: "tts-1" },
          { id: "gpt-5-mini" },
          { id: "gpt-99" },
        ],
      });
    const list = await listModelsFor(await resolveProvider("openai"));

    expect(list).toEqual({
      models: [
        { id: "gpt-5", label: "gpt-5", efforts: ["low", "medium", "high"], thinking: true },
        { id: "gpt-5-mini", label: "gpt-5-mini", efforts: ["low", "medium", "high"], thinking: true },
        // Not known to the app, so no effort is offered.
        { id: "gpt-99", label: "gpt-99", efforts: [] },
      ],
      source: "api",
    });
  });

  it("explains a refused request, and treats an unknown model as unavailable for the fallback", async () => {
    net.routes[CHAT] = () => reply({ error: { message: 'model "nope" not found' } }, 404);
    const error = await runClaude({
      config: claude({ model: "nope" }),
      prompt: "q",
      system: "",
      onText: () => {},
      signal: signal(),
    }).catch((error) => error);

    expect(error.message).toBe(
      'ollama refused the request (404): model "nope" not found The model may not exist on this provider.',
    );
    expect(isModelUnavailable(error)).toBe(true);
  });
});
