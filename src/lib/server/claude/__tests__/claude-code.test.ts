import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

// A fake Agent SDK: query() records its options and replays the queued messages.
const queries: {
  prompt: string;
  options: Record<string, unknown>;
}[] = [];

let messages: Record<string, unknown>[] = [];

vi.mock("@anthropic-ai/claude-agent-sdk", () => ({
  query: (params: { prompt: string; options: Record<string, unknown> }) => {
    queries.push(params);
    const replay = messages;

    return (async function* () {
      for (const message of replay) {
        if (message.type === "throw") {
          throw new Error(String(message.text));
        }

        yield message;
      }
    })();
  },
}));

const { allowOnly, claudeCodeEnv, runClaudeCode } = await import("#lib/server/claude/claude-code.ts");
const { NOT_SIGNED_IN } = await import("#lib/server/claude/session-reader.ts");

const usage = { input_tokens: 3, output_tokens: 4, cache_read_input_tokens: 5, cache_creation_input_tokens: 6 };
const init = { type: "system", subtype: "init", model: "claude-opus-5-5" };
const delta = (text: string) => ({
  type: "stream_event",
  parent_tool_use_id: null,
  event: { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } },
});

const streamEvent = (event: Record<string, unknown>) => ({ type: "stream_event", parent_tool_use_id: null, event });
/** The end of a reply that reached max tokens. */
const cutOff = streamEvent({
  type: "message_delta",
  delta: { stop_reason: "max_tokens" },
  usage: { output_tokens: 1000 },
});

const assistant = (
  content: unknown[],
  extra: Record<string, unknown> = {},
) => ({
  type: "assistant",
  parent_tool_use_id: null,
  message: { content },
  ...extra,
});

const success = (extra: Record<string, unknown> = {}) => ({
  type: "result",
  subtype: "success",
  is_error: false,
  result: "",
  stop_reason: "end_turn",
  num_turns: 1,
  total_cost_usd: 0.01,
  usage,
  ...extra,
});

function run(patch: Partial<Parameters<typeof runClaudeCode>[0]> = {}) {
  const streamed: string[] = [];
  const result = runClaudeCode({
    prompt: "question",
    system: "be brief",
    model: "claude-opus-5-5",
    effort: "low",
    maxTokens: 1000,
    maxTurns: 1,
    signal: new AbortController().signal,
    onText: (delta) => streamed.push(delta),
    ...patch,
  });

  return { result, streamed };
}

beforeEach(() => {
  queries.length = 0;
  messages = [];
});

describe("runClaudeCode", () => {
  it("streams the text and returns it with usage, using nothing from this machine's Claude Code setup", async () => {
    messages = [init, delta("Hel"), delta("lo"), assistant([{ type: "text", text: "Hello" }]), success()];
    const { result, streamed } = run();
    const { text, meta } = await result;

    expect(text).toBe("Hello");
    expect(streamed).toEqual(["Hel", "lo"]);
    expect(meta).toMatchObject({
      model: "claude-opus-5-5",
      signIn: "claude-login",
      inputTokens: 3,
      outputTokens: 4,
      cacheReadTokens: 5,
      cacheWriteTokens: 6,
      estimatedCostUsd: 0.01,
    });

    const options = queries[0].options;

    expect(options).toMatchObject({
      model: "claude-opus-5-5",
      systemPrompt: "be brief",
      effort: "low",
      thinking: { type: "adaptive", display: "omitted" },
      maxTurns: 1,
      tools: [],
      settingSources: [],
      strictMcpConfig: true,
      persistSession: false,
    });

    expect((options.env as Record<string, string>).CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBe("1000");
  });

  it("returns structured output as JSON and doesn't stream the text around it", async () => {
    messages = [init, delta("Let me answer."), success({ structured_output: { city: "Paris" } })];
    const schema = { type: "object", properties: { city: { type: "string" } } };
    const { result, streamed } = run({ schema });

    expect((await result).text).toBe('{"city":"Paris"}');
    expect(streamed).toEqual(['{"city":"Paris"}']);
    expect(queries[0].options.outputFormat).toEqual({
      type: "json_schema",
      schema,
    });
  });

  it("stops at max tokens, before Claude Code asks for the rest, with the tokens used so far", async () => {
    messages = [
      init,
      streamEvent({
        type: "message_start",
        message: { usage },
      }),
      delta("one\ntw"),
      assistant([{ type: "text", text: "one\ntw" }]),
      cutOff,
      assistant([{ type: "text", text: "o" }]),
      success(),
    ];
    const { text, meta } = await run().result;

    expect(text).toBe("one\ntw");
    expect(meta).toEqual({
      model: "claude-opus-5-5",
      signIn: "claude-login",
      stopReason: "max_tokens",
      truncated: true,
      turns: 1,
      inputTokens: 3,
      outputTokens: 1000,
      cacheReadTokens: 5,
      cacheWriteTokens: 6,
    });
  });

  it("leaves JSON and tool calls that were cut off for Claude Code to have written again", async () => {
    const start = streamEvent({
      type: "message_start",
      message: { usage },
    });

    messages = [init, start, cutOff, success({ structured_output: { city: "Paris" } })];
    expect((await run({ schema: { type: "object" } }).result).text).toBe('{"city":"Paris"}');
    messages = [
      init,
      start,
      streamEvent({
        type: "content_block_start",
        index: 0,
        content_block: { type: "tool_use" },
      }),
      cutOff,
      assistant([{ type: "text", text: "Done" }]),
      success(),
    ];
    expect((await run().result).text).toBe("Done");
  });

  it("leaves the notes between tool calls out of the answer when asked to", async () => {
    messages = [
      init,
      assistant([{ type: "text", text: "Next I'm updating the README." }]),
      assistant([{ type: "tool_use", id: "1", name: "edit_file", input: {} }]),
      assistant([{ type: "text", text: "## Summary" }]),
      success(),
    ];

    expect((await run({ lastReplyOnly: true }).result).text).toBe("## Summary");
    expect((await run().result).text).toBe("Next I'm updating the README.## Summary");
  });

  it("reports tool calls", async () => {
    const calls: string[] = [];

    messages = [init, assistant([{ type: "tool_use", id: "t", name: "WebSearch", input: { query: "q" } }]), success()];
    await run({
      onToolUse: (
        name,
        input,
      ) => calls.push(`${name} ${input.query}`),
    }).result;
    expect(calls).toEqual(["WebSearch q"]);
  });

  it("explains how to sign in when Claude Code has no login", async () => {
    messages = [
      init,
      assistant([{ type: "text", text: "Not logged in · Please run /login" }], { error: "authentication_failed" }),
      success({
        is_error: true,
        result: "Not logged in · Please run /login",
      }),
    ];
    await expect(run().result).rejects.toThrow(NOT_SIGNED_IN);
  });

  it("explains a sign-in failure that ends the process", async () => {
    messages = [{ type: "throw", text: "Claude Code process exited: Invalid API key · Please run /login" }];
    await expect(run().result).rejects.toThrow(NOT_SIGNED_IN);
  });

  it("names the turn limit when Claude runs out of turns", async () => {
    messages = [init, { ...success(), subtype: "error_max_turns", errors: [] }];
    await expect(run({ maxTurns: 4 }).result).rejects.toThrow("limit of 4 turns");
  });

  it("fails on a refusal", async () => {
    messages = [init, success({ stop_reason: "refusal" })];
    await expect(run().result).rejects.toThrow("declined");
  });
});

describe("claudeCodeEnv", () => {
  it("leaves out the app's secrets and API credentials", () => {
    const env = claudeCodeEnv(500, {
      HOME: "/home/me",
      PATH: "/bin",
      SECRET_GITHUB_TOKEN: "s1",
      ANTHROPIC_API_KEY: "k",
      ANTHROPIC_AUTH_TOKEN: "t",
      APP_PASSWORD: "p",
    });

    expect(env).toMatchObject({
      HOME: "/home/me",
      PATH: "/bin",
      CLAUDE_CODE_MAX_OUTPUT_TOKENS: "500",
    });
    expect(Object.keys(env)).not.toContain("SECRET_GITHUB_TOKEN");
    expect(Object.keys(env)).not.toContain("ANTHROPIC_API_KEY");
    expect(Object.keys(env)).not.toContain("ANTHROPIC_AUTH_TOKEN");
    expect(Object.keys(env)).not.toContain("APP_PASSWORD");
  });
});

describe("allowOnly", () => {
  const policy = { blockPrivate: true, allowedHosts: [] };
  const ask = (
    name: string,
    input: Record<string, unknown>,
  ) => allowOnly(["WebSearch", "WebFetch"], policy)(name, input, {} as never);

  it("allows the named tools and refuses the rest", async () => {
    expect((await ask("WebSearch", { query: "q" }))?.behavior).toBe("allow");
    expect((await ask("Bash", { command: "ls" }))?.behavior).toBe("deny");
  });

  it("refuses WebFetch URLs the network rules block", async () => {
    expect((await ask("WebFetch", { url: "http://127.0.0.1:3000/" }))?.behavior).toBe("deny");
  });
});
