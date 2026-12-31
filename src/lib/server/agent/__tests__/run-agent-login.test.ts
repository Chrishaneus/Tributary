import { beforeEach, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { AgentConfig } from "#lib/common/types.ts";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: undefined, CLAUDE_SIGN_IN: "claude-login" }));

vi.mock("$app/env/private", () => env);

// A fake Agent SDK. query() calls the first MCP tool the way Claude Code would, then answers.
const queries: Record<string, unknown>[] = [];

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  tool: (
    name: string,
    description: string,
    shape: unknown,
    handler: (args: unknown) => Promise<unknown>,
  ) => ({
    name,
    description,
    shape,
    handler,
  }),
  createSdkMcpServer: (options: unknown) => options,
  query: ({ options }: { options: Record<string, unknown> }) => {
    queries.push(options);
    return (async function* () {
      yield { type: "system", subtype: "init", model: "claude-opus-5-5" };
      const servers = options.mcpServers as Record<
        string,
        { tools: { handler: (args: unknown) => Promise<unknown> }[] }
      >;
      const input = { method: "GET", url: "https://example.com/" };

      yield {
        type: "assistant",
        parent_tool_use_id: null,
        message: { content: [{ type: "tool_use", id: "t1", name: "mcp__workflow__http_request", input }] },
      };

      const toolResult = await servers.workflow.tools[0].handler(input);

      yield {
        type: "assistant",
        parent_tool_use_id: null,
        message: { content: [{ type: "text", text: `Got: ${JSON.stringify(toolResult).slice(0, 60)}` }] },
      };
      yield {
        type: "result",
        subtype: "success",
        is_error: false,
        result: "",
        stop_reason: "end_turn",
        num_turns: 2,
        total_cost_usd: 0,
        usage: { input_tokens: 1, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      };
    })();
  },
}));

// The HTTP tool's requests, answered without the network.
const fetched: string[] = [];

vi.mock("#lib/server/security/network-guard.ts", async (original) => ({
  ...(await original<object>()),
  guardedFetch: async (url: string) => {
    fetched.push(url);
    return new Response("page body", {
      status: 200,
      statusText: "OK",
      headers: { "content-type": "text/plain" },
    });
  },
}));

const { runAgent } = await import("#lib/server/agent/run-agent.ts");

const config = (patch: Partial<AgentConfig> = {}): AgentConfig => ({ ...NODE_DEFAULTS.agent.config, ...patch });

beforeEach(() => {
  queries.length = 0;
  fetched.length = 0;
});

it("runs the node's tools in this app when Claude Code calls them", async () => {
  const progress: string[] = [];
  const { text, meta } = await runAgent({
    config: config({
      httpTool: true,
      pageTool: false,
      gitTool: false,
      webSearch: true,
      maxTurns: 7,
    }),
    task: "the task",
    system: "",
    context: { signal: new AbortController().signal, policy: { blockPrivate: true, allowedHosts: [] } },
    callbacks: { onText: () => {}, onProgress: (line) => progress.push(line) },
  });

  expect(fetched).toEqual(["https://example.com/"]);
  expect(text).toContain("page body");
  expect(progress).toEqual(["http_request GET https://example.com/"]);
  expect(meta).toMatchObject({
    signIn: "claude-login",
    toolCalls: [{ name: "http_request", ok: true }],
  });
  expect(queries[0]).toMatchObject({
    maxTurns: 7,
    tools: ["WebSearch"],
  });

  const canUseTool = queries[0].canUseTool as (
    name: string,
    input: object,
    options: object,
  ) => Promise<{ behavior: string }>;

  expect((await canUseTool("mcp__workflow__http_request", {}, {})).behavior).toBe("allow");
  expect((await canUseTool("Bash", { command: "ls" }, {})).behavior).toBe("deny");
});
