import { NODE_DEFAULTS } from "#lib/common/constants";
import type { AgentConfig, ToolCallRecord } from "#lib/common/types";
import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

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

// The HTTP tool's requests, answered without the network.
const fetched: string[] = [];

vi.mock("#lib/server/security/network-guard.ts", () => ({
  guardedFetch: async (url: string) => {
    fetched.push(url);
    return new Response(`body of ${url}`, {
      status: 200,
      statusText: "OK",
      headers: { "content-type": "text/plain" },
    });
  },
}));

// An MCP server with one tool, answered without starting a server.
const mcpCalls: unknown[][] = [];

vi.mock("#lib/server/mcp/client.ts", () => ({
  listTools: async () => [
    {
      name: "echo",
      description: "Repeats text.",
      inputSchema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
    },
  ],
  listResources: async () => [{ uri: "notes://today", name: "today", description: "Today's notes." }],
  readResource: async (
    server: string,
    uri: string,
  ) => `${server} read ${uri}`,
  callTool: async ({
    server,
    tool,
    args,
  }: {
    server: string;
    tool: string;
    args: { text: string };
  }) => {
    mcpCalls.push([server, tool, args]);
    return `echo: ${args.text}`;
  },
}));

const { runAgent } = await import("#lib/server/agent/run-agent.ts");

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const config = (patch: Partial<AgentConfig> = {}): AgentConfig => ({ ...NODE_DEFAULTS.agent.config, ...patch });
const toolUse = (
  id: string,
  input: unknown,
) => ({ type: "tool_use", id, name: "http_request", input });
const answer = (text: string) => ({ model: "m", stop_reason: "end_turn", content: [{ type: "text", text }], usage });

function run(
  config: AgentConfig,
  askApproval?: (message: string) => Promise<{
    approved: boolean;
    note: string;
  }>,
) {
  const progress: string[] = [];
  const calls: ToolCallRecord[] = [];
  const result = runAgent({
    config,
    task: "the task",
    system: "",
    context: {
      signal: new AbortController().signal,
      policy: { blockPrivate: true, allowedHosts: [] } as never,
      ...(askApproval ? { askApproval } : {}),
    },
    callbacks: { onText: () => {}, onProgress: (line) => progress.push(line), onToolCall: (call) => calls.push(call) },
  });

  return { result, progress, calls };
}

beforeEach(() => {
  env.MOCK_CLAUDE = false;
  requests.length = 0;
  replies.length = 0;
  fetched.length = 0;
});

describe("runAgent", () => {
  it("runs a turn's tool calls and sends all their results back in one message", async () => {
    const calls = [toolUse("t1", { url: "https://a.example" }), toolUse("t2", { url: "https://b.example" })];

    replies.push(
      {
        model: "m",
        stop_reason: "tool_use",
        content: calls,
        usage,
      },
      answer("done"),
    );

    const { result, progress } = run(config());
    const out = await result;

    expect(fetched.sort()).toEqual(["https://a.example", "https://b.example"]);
    expect(requests).toHaveLength(2);

    const messages = requests[1].messages as {
      role: string;
      content: {
        tool_use_id: string;
        content: string;
      }[];
    }[];

    expect(messages).toHaveLength(3);
    expect(messages[1]).toEqual({
      role: "assistant",
      content: calls,
    });
    expect(messages[2].role).toBe("user");
    expect(messages[2].content.map((result) => result.tool_use_id)).toEqual(["t1", "t2"]);
    expect(messages[2].content[0].content).toContain("body of https://a.example");
    expect(progress).toEqual(["http_request https://a.example", "http_request https://b.example"]);
    expect(out.text).toBe("done");
    expect(out.meta).toMatchObject({
      turns: 2,
      inputTokens: 20,
      outputTokens: 10,
    });
  });

  it("answers invalid tool input with an error result instead of running the tool", async () => {
    replies.push(
      {
        model: "m",
        stop_reason: "tool_use",
        content: [toolUse("t1", { method: "GET" })],
        usage,
      },
      answer("ok"),
    );

    const { result, calls } = run(config());
    const out = await result;

    expect(fetched).toEqual([]);
    const messages = requests[1].messages as {
      content: {
        is_error?: boolean;
        content: string;
      }[];
    }[];

    expect(messages[2].content[0]).toMatchObject({ is_error: true });
    expect(messages[2].content[0].content).toContain('"url" is required');

    const failed = {
      name: "http_request",
      ok: false,
      input: '{\n  "method": "GET"\n}',
      result: 'Invalid input: "url" is required.',
    };

    expect(out.meta.toolCalls).toEqual([failed]);
    expect(calls).toEqual([failed]);
  });

  it("switches tools off on the last allowed turn and asks for an answer", async () => {
    replies.push(
      {
        model: "m",
        stop_reason: "tool_use",
        content: [toolUse("t1", { url: "https://a.example" })],
        usage,
      },
      answer("final"),
    );

    const out = await run(config({ maxTurns: 2 })).result;

    expect(requests[0]).not.toHaveProperty("tool_choice");
    expect(requests[1].tool_choice).toEqual({ type: "none" });

    const last = (
      requests[1].messages as {
        content: {
          type: string;
          text?: string;
        }[];
      }[]
    )[2].content.at(-1);

    expect(last).toMatchObject({ type: "text" });
    expect(last?.text).toMatch(/final answer/);
    expect(out.text).toBe("final");
  });

  it("offers the tools of its MCP servers and calls them through the server", async () => {
    replies.push(
      {
        model: "m",
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "t1", name: "files__echo", input: { text: "hi" } }],
        usage,
      },
      answer("done"),
    );

    mcpCalls.length = 0;

    const out = await run(
      config({
        httpTool: false,
        mcpServers: ["files"],
      }),
    ).result;

    const tools = requests[0].tools as {
      name: string;
      description: string;
      input_schema: unknown;
    }[];

    expect(tools).toEqual([
      expect.objectContaining({
        name: "files__echo",
        description: 'From the MCP server "files". Repeats text.',
        input_schema: { type: "object", properties: { text: { type: "string" } }, required: ["text"] },
      }),
      // The server has resources, so the agent can read them.
      expect.objectContaining({
        name: "files__read_resource",
        description: expect.stringContaining("- notes://today (today: Today's notes.)"),
      }),
    ]);

    expect(mcpCalls).toEqual([["files", "echo", { text: "hi" }]]);
    const messages = requests[1].messages as { content: { content: string }[] }[];

    expect(messages[2].content[0].content).toBe("echo: hi");
    expect(out.meta.toolCalls).toEqual([
      { name: "files__echo", ok: true, input: '{\n  "text": "hi"\n}', result: "echo: hi" },
    ]);
  });

  it("asks a person before each call to a server set to ask first, and tells Claude when it's rejected", async () => {
    const echo = (
      id: string,
      text: string,
    ) => ({
      model: "m",
      stop_reason: "tool_use",
      content: [{ type: "tool_use", id, name: "files__echo", input: { text } }],
      usage,
    });

    replies.push(echo("t1", "yes please"), echo("t2", "no thanks"), answer("done"));
    mcpCalls.length = 0;
    const asked: string[] = [];
    const decide = async (message: string) => {
      asked.push(message);
      return message.includes("yes please") ? { approved: true, note: "" } : { approved: false, note: "not today" };
    };

    const { result, calls } = run(
      config({
        httpTool: false,
        mcpServers: ["files"],
        mcpAsk: ["files"],
      }),
      decide,
    );

    await result;

    expect(asked).toEqual([
      'Claude wants to call the tool "echo" of the MCP server "files" with:\n\n{\n  "text": "yes please"\n}',
      expect.stringContaining('"text": "no thanks"'),
    ]);
    expect(mcpCalls).toEqual([["files", "echo", { text: "yes please" }]]);
    expect(calls.map((call) => [call.ok, call.result])).toEqual([
      [true, "echo: yes please"],
      [false, "A person rejected this call: not today. Don't try it again."],
    ]);
  });

  it("doesn't call a server set to ask first when no one can be asked", async () => {
    replies.push(
      {
        model: "m",
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "t1", name: "files__echo", input: { text: "hi" } }],
        usage,
      },
      answer("done"),
    );

    mcpCalls.length = 0;
    const { result, calls } = run(
      config({
        httpTool: false,
        mcpServers: ["files"],
        mcpAsk: ["files"],
      }),
    );

    await result;
    expect(mcpCalls).toEqual([]);
    expect(calls[0]).toMatchObject({
      ok: false,
      result: expect.stringContaining("need approval"),
    });
  });

  it("reads an MCP server's resources", async () => {
    replies.push(
      {
        model: "m",
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "t1", name: "files__read_resource", input: { uri: "notes://today" } }],
        usage,
      },
      answer("done"),
    );

    const { result, calls } = run(
      config({
        httpTool: false,
        mcpServers: ["files"],
      }),
    );

    await result;
    expect(calls).toEqual([
      expect.objectContaining({
        ok: true,
        result: "files read notes://today",
      }),
    ]);
  });

  it("sends only the tools that are switched on", async () => {
    replies.push(answer("a"));
    await run(
      config({
        httpTool: false,
        gitTool: true,
        webSearch: true,
      }),
    ).result;
    const names = (requests[0].tools as { name: string }[]).map((tool) => tool.name);

    expect(names).toEqual(["git_read", "web_search"]);
  });

  it("fails when a tool call is cut off at Max tokens", async () => {
    replies.push({
      model: "m",
      stop_reason: "max_tokens",
      content: [toolUse("t1", { url: "https://a." })],
      usage,
    });
    await expect(run(config()).result).rejects.toThrow(/cut off at Max tokens/);
    expect(fetched).toEqual([]);
  });

  it("fails on a refusal", async () => {
    replies.push({
      model: "m",
      stop_reason: "refusal",
      stop_details: { type: "refusal", category: "cyber" },
      content: [],
      usage,
    });
    await expect(run(config()).result).rejects.toThrow(/declined.*cyber/);
  });

  it("answers without calling Claude in mock mode", async () => {
    env.MOCK_CLAUDE = true;
    const { result, progress } = run(config());
    const out = await result;

    expect(requests).toHaveLength(0);
    expect(out.text).toContain("the task");
    expect(progress[0]).toMatch(/http_request/);
  });
});
