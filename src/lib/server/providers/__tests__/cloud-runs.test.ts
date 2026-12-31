import { beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { AgentConfig, ClaudeConfig } from "#lib/common/types.ts";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

vi.mock("$app/env/private", () => env);

// The cloud's client is faked: each stream() call records its request and answers with the next reply.
const requests: Record<string, unknown>[] = [];
const replies: Record<string, unknown>[] = [];
const fakeClient = {
  beta: {
    messages: {
      stream: (params: Record<string, unknown>) => {
        requests.push(structuredClone(params));
        const message = replies.shift();

        return { on: () => {}, finalMessage: async () => message };
      },
    },
  },
};

vi.mock("#lib/server/providers/claude-clients.ts", async (original) => ({
  ...(await original<typeof import("#lib/server/providers/claude-clients.ts")>()),
  claudeClient: vi.fn(async () => fakeClient),
}));

const { runClaude } = await import("#lib/server/claude/client.ts");
const { runAgent } = await import("#lib/server/agent/run-agent.ts");
const { temporaryProviders } = await import("#lib/testing/providers.ts");

const save = temporaryProviders();
const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const answer = (
  model: string,
  text = "hi",
) => ({
  model,
  stop_reason: "end_turn",
  content: [{ type: "text", text }],
  usage,
});

const signal = () => new AbortController().signal;

beforeEach(async () => {
  requests.length = 0;
  replies.length = 0;
  await save([
    { id: "aws", kind: "bedrock", region: "us-east-1" },
    { id: "gcp", kind: "vertex", region: "global", projectId: "acme" },
  ]);
});

describe("Claude nodes on a cloud provider", () => {
  it("sends Bedrock's model id, without server-side fallbacks, and records the provider", async () => {
    replies.push(answer("anthropic.claude-opus-5-5"));
    const config: ClaudeConfig = { ...NODE_DEFAULTS.claude.config, provider: "aws", model: "claude-opus-5-5" };
    const result = await runClaude({
      config,
      prompt: "question",
      system: "",
      onText: () => {},
      signal: signal(),
    });

    expect(requests[0].model).toBe("anthropic.claude-opus-5-5");
    expect(requests[0]).not.toHaveProperty("fallbacks");
    expect(requests[0]).not.toHaveProperty("betas");
    expect(result.meta).toMatchObject({
      model: "claude-opus-5-5",
      provider: "aws",
      providerKind: "bedrock",
    });
  });

  it("asks Vertex AI for its basic web search, and refuses web fetch there", async () => {
    replies.push(answer("claude-opus-5-6"));
    const config: ClaudeConfig = {
      ...NODE_DEFAULTS.claude.config,
      provider: "gcp",
      model: "claude-opus-5-6",
      webSearch: true,
    };

    await runClaude({
      config,
      prompt: "question",
      system: "",
      onText: () => {},
      signal: signal(),
    });
    expect(requests[0].tools).toEqual([{ type: "web_search_20250305", name: "web_search", max_uses: 5 }]);
    await expect(
      runClaude({
        config: { ...config, webFetch: true },
        prompt: "q",
        system: "",
        onText: () => {},
        signal: signal(),
      }),
    ).rejects.toThrow("Web fetch isn't available on this provider");
  });

  it("runs an Agent on the cloud too", async () => {
    replies.push(answer("anthropic.claude-sonnet-5-5", "done"));
    const config: AgentConfig = { ...NODE_DEFAULTS.agent.config, provider: "aws", model: "claude-sonnet-5-5" };
    const result = await runAgent({
      config,
      task: "task",
      system: "",
      context: { signal: signal(), policy: { blockPrivate: false, allowedHosts: [] } },
      callbacks: {
        onText: () => {},
        onProgress: () => {},
      },
    });

    expect(requests[0].model).toBe("anthropic.claude-sonnet-5-5");
    expect(result).toMatchObject({
      text: "done",
      meta: { provider: "aws", model: "claude-sonnet-5-5" },
    });
  });

  it("says when a node's provider isn't set up any more", async () => {
    const config: ClaudeConfig = { ...NODE_DEFAULTS.claude.config, provider: "gone" };
    await expect(
      runClaude({
        config,
        prompt: "q",
        system: "",
        onText: () => {},
        signal: signal(),
      }),
    ).rejects.toThrow('The provider "gone" isn\'t set up.');
  });
});
