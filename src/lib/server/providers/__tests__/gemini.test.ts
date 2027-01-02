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
const { fakeNetwork, reply } = await import("#lib/testing/social.ts");
const { eventStream, temporaryProviders } = await import("#lib/testing/providers.ts");

const net = fakeNetwork();
const save = temporaryProviders();
const API = "https://generativelanguage.googleapis.com/v1beta";
const STREAM = `POST ${API}/models/gemini-2.5-flash:streamGenerateContent?alt=sse`;
const signal = () => new AbortController().signal;

beforeAll(() => {
  process.env.SECRET_TEST_GEMINI_KEY = "gemini-key";
});
beforeEach(async () => {
  await save([{ id: "gemini", kind: "gemini", apiKeySecret: "TEST_GEMINI_KEY", defaultModel: "gemini-2.5-flash" }]);
});

const parts = (
  content: unknown[],
  finishReason?: string,
  usage?: Record<string, number>,
) => ({
  candidates: [{ content: { role: "model", parts: content }, ...(finishReason ? { finishReason } : {}) }],
  ...(usage ? { usageMetadata: usage } : {}),
  modelVersion: "gemini-2.5-flash",
});

describe("Gemini", () => {
  it("streams a Claude node's answer, leaving out thought parts, on the provider's default model", async () => {
    net.routes[STREAM] = () =>
      eventStream([
        parts([{ text: "planning", thought: true }]),
        parts([{ text: "Bonjour" }]),
        parts([{ text: "!" }], "STOP", {
          promptTokenCount: 8,
          candidatesTokenCount: 2,
          thoughtsTokenCount: 5,
        }),
      ]);
    const config: ClaudeConfig = { ...NODE_DEFAULTS.claude.config, provider: "gemini", model: "" };
    // The node's empty model means the provider's default, which execute-node fills in.
    const result = await runClaude({
      config: { ...config, model: "gemini-2.5-flash" },
      prompt: "Greet",
      system: "In French.",
      onText: () => {},
      signal: signal(),
    });

    expect(result).toMatchObject({
      text: "Bonjour!",
      meta: { inputTokens: 8, outputTokens: 7, providerKind: "gemini" },
    });
    expect(net.calls[0].headers["x-goog-api-key"]).toBe("gemini-key");
    expect(net.calls[0].json).toMatchObject({
      systemInstruction: { parts: [{ text: "In French." }] },
      contents: [{ role: "user", parts: [{ text: "Greet" }] }],
      generationConfig: { maxOutputTokens: NODE_DEFAULTS.claude.config.maxTokens },
    });
  });

  it.each([
    [undefined, "reply ended before it was complete."],
    ["MALFORMED_FUNCTION_CALL", "reply ended before it was complete (MALFORMED_FUNCTION_CALL)."],
  ])("fails when the reply breaks off with the reason %s", async (reason, message) => {
    net.routes[STREAM] = () => eventStream([parts([{ text: "Bon" }], reason)]);
    await expect(
      runClaude({
        config: { ...NODE_DEFAULTS.claude.config, provider: "gemini", model: "gemini-2.5-flash" },
        prompt: "Greet",
        system: "",
        onText: () => {},
        signal: signal(),
      }),
    ).rejects.toThrow(message);
  });

  it("sends the effort as a thinking level, streams the thinking, and estimates the cost", async () => {
    net.routes[`POST ${API}/models/gemini-3.1-pro-preview:streamGenerateContent?alt=sse`] = () =>
      eventStream([
        parts([{ text: "Weighing it up", thought: true }]),
        {
          ...parts([{ text: "Yes" }], "STOP", {
            promptTokenCount: 250_000,
            cachedContentTokenCount: 50_000,
            candidatesTokenCount: 400,
            thoughtsTokenCount: 600,
          }),
          modelVersion: "gemini-3.1-pro-preview",
        },
      ]);
    const thinking: string[] = [];
    const result = await runClaude({
      config: {
        ...NODE_DEFAULTS.claude.config,
        provider: "gemini",
        model: "gemini-3.1-pro-preview",
        effort: "max",
        showThinking: true,
      },
      prompt: "q",
      system: "",
      onText: () => {},
      onThinking: (delta) => thinking.push(delta),
      signal: signal(),
    });

    // The model goes up to high, so max is lowered to it.
    expect(net.calls[0].json).toMatchObject({
      generationConfig: { thinkingConfig: { thinkingLevel: "HIGH", includeThoughts: true } },
    });
    expect(thinking).toEqual(["Weighing it up"]);
    expect(result.text).toBe("Yes");
    expect(result.meta).toMatchObject({
      inputTokens: 200_000,
      cacheReadTokens: 50_000,
      outputTokens: 1000,
    });
    // Over 200,000 tokens of prompt, so every token is at the higher rate.
    expect(result.meta.estimatedCostUsd).toBeCloseTo(0.2 * 4 + 0.05 * 0.4 + 0.001 * 18);
  });

  it("asks for JSON with the schema, and reports a declined answer", async () => {
    net.routes[STREAM] = () => eventStream([parts([{ text: '{"ok":true}' }], "STOP")]);
    const schema = { type: "object", properties: { ok: { type: "boolean" } }, required: ["ok"] };
    const config: ClaudeConfig = {
      ...NODE_DEFAULTS.claude.config,
      provider: "gemini",
      model: "gemini-2.5-flash",
      outputFormat: "json",
      jsonSchema: JSON.stringify(schema),
    };

    await runClaude({
      config,
      prompt: "q",
      system: "",
      onText: () => {},
      signal: signal(),
    });
    expect(net.calls[0].json).toMatchObject({
      generationConfig: { responseMimeType: "application/json", responseJsonSchema: schema },
    });
    // Gemini 2.5 refuses a thinking level.
    expect(net.calls[0].json).not.toHaveProperty("generationConfig.thinkingConfig");
  });

  it("sends function calls back with their thought signatures, and the tool's result", async () => {
    let turn = 0;
    const call = {
      functionCall: { id: "fc1", name: "http_request", args: { url: "https://example.com/data" } },
      thoughtSignature: "sig-1",
    };

    net.routes[STREAM] = () =>
      ++turn === 1 ? eventStream([parts([call], "STOP")]) : eventStream([parts([{ text: "It says 42." }], "STOP")]);
    net.routes["GET https://example.com/data"] = () => new Response("answer: 42");
    const config: AgentConfig = {
      ...NODE_DEFAULTS.agent.config,
      provider: "gemini",
      model: "gemini-2.5-flash",
      httpTool: true,
    };

    const result = await runAgent({
      config,
      task: "Read it",
      system: "",
      context: { signal: signal(), policy: { blockPrivate: false, allowedHosts: [] } },
      callbacks: {
        onText: () => {},
        onProgress: () => {},
      },
    });

    expect(result.text).toBe("It says 42.");
    const second = net.calls.filter((call) => call.url.includes(":streamGenerateContent"))[1].json as {
      contents: unknown[];
      tools: {
        functionDeclarations: {
          name: string;
          parametersJsonSchema: unknown;
        }[];
      }[];
    };

    expect(second.tools[0].functionDeclarations[0].name).toBe("http_request");
    expect(second.contents.slice(1)).toEqual([
      { role: "model", parts: [call] },
      {
        role: "user",
        parts: [
          {
            functionResponse: {
              id: "fc1",
              name: "http_request",
              response: { result: expect.stringContaining("answer: 42") },
            },
          },
        ],
      },
    ]);
  });

  it("lists models that generate content", async () => {
    net.routes[`GET ${API}/models`] = () =>
      reply({
        models: [
          {
            name: "models/gemini-2.5-flash",
            displayName: "Gemini 2.5 Flash",
            outputTokenLimit: 65536,
            supportedGenerationMethods: ["generateContent"],
            thinking: true,
          },
          { name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-embedding-001", supportedGenerationMethods: ["embedContent"] },
        ],
      });
    expect((await listModelsFor(await resolveProvider("gemini"))).models).toEqual([
      { id: "gemini-2.5-flash", label: "Gemini 2.5 Flash", efforts: [], thinking: true, maxTokens: 65536 },
      { id: "gemini-3.8-flash", label: "models/gemini-3.8-flash", efforts: ["low", "medium", "high"] },
    ]);
  });
});
