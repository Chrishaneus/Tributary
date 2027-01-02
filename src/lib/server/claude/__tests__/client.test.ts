import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants";
import type { ClaudeConfig } from "#lib/common/types";

// API sign-in, so these tests use the fake client below and never the Claude Code login on the machine.
const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

vi.mock("$app/env/private", () => env);

// A fake SDK client: each stream() call returns the next queued message.
const requests: Record<string, unknown>[] = [];
const replies: Record<string, unknown>[] = [];

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}

  class Anthropic {
    static APIError = APIError;
    beta = {
      messages: {
        stream: (params: Record<string, unknown>) => {
          requests.push(structuredClone(params));
          const message = replies.shift();

          return { on: () => {}, finalMessage: async () => message };
        },
      },
    };
  }

  return { default: Anthropic };
});

const { runClaude } = await import("#lib/server/claude/client.ts");

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const config = (patch: Partial<ClaudeConfig> = {}): ClaudeConfig => ({ ...NODE_DEFAULTS.claude.config, ...patch });
const run = (config: ClaudeConfig) =>
  runClaude({
    config,
    prompt: "question",
    system: "",
    onText: () => {},
    signal: new AbortController().signal,
  });

beforeEach(() => {
  requests.length = 0;
  replies.length = 0;
});

describe("runClaude", () => {
  it("sends web tools only when they're switched on", async () => {
    replies.push({
      model: "m",
      stop_reason: "end_turn",
      content: [{ type: "text", text: "a" }],
      usage,
    });
    await run(config());
    expect(requests[0]).not.toHaveProperty("tools");

    replies.push({
      model: "m",
      stop_reason: "end_turn",
      content: [{ type: "text", text: "a" }],
      usage,
    });
    await run(
      config({
        webSearch: true,
        webFetch: true,
      }),
    );
    expect(requests[1].tools).toEqual([
      { type: "web_search_20260318", name: "web_search", max_uses: 5 },
      { type: "web_fetch_20260318", name: "web_fetch", max_uses: 5 },
    ]);
  });

  it("resumes a paused turn with the assistant content and container, then joins the text", async () => {
    const paused = [
      { type: "text", text: "Searching… " },
      { type: "server_tool_use", id: "s1", name: "web_search", input: {} },
    ];

    replies.push(
      {
        model: "m",
        stop_reason: "pause_turn",
        content: paused,
        container: { id: "ctr_1" },
        usage: { ...usage, server_tool_use: { web_search_requests: 1 } },
      },
      {
        model: "m",
        stop_reason: "end_turn",
        content: [{ type: "text", text: "Found it." }],
        usage,
      },
    );

    const result = await run(config({ webSearch: true }));

    expect(requests).toHaveLength(2);
    expect(requests[1].messages).toEqual([
      { role: "user", content: "question" },
      { role: "assistant", content: paused },
    ]);
    expect(requests[1].container).toBe("ctr_1");
    expect(result.text).toBe("Searching… Found it.");
    expect(result.meta).toMatchObject({
      inputTokens: 20,
      outputTokens: 10,
      webSearches: 1,
    });
  });

  it("gives up after too many resumes", async () => {
    for (let i = 0; i < 10; i++) {
      replies.push({
        model: "m",
        stop_reason: "pause_turn",
        content: [],
        usage,
      });
    }

    await expect(run(config({ webSearch: true }))).rejects.toThrow(/still using web tools/);
    expect(requests).toHaveLength(6);
  });

  it("reports refusals", async () => {
    replies.push({
      model: "m",
      stop_reason: "refusal",
      stop_details: { type: "refusal", category: "cyber" },
      content: [],
      usage,
    });
    await expect(run(config())).rejects.toThrow(/declined.*cyber/);
  });
});
