import Anthropic from "@anthropic-ai/sdk";
import { MOCK_CLAUDE } from "$app/env/private";
import { toolCallRecord, type AgentConfig, type ToolCallRecord } from "#lib/common/types.ts";
import { runAgentWithClaudeLogin } from "#lib/server/agent/run-agent-login.ts";
import { runToolCall, toolsFor, type AgentTool, type ToolContext } from "#lib/server/agent/tools.ts";
import { CREDENTIALS_HINT } from "#lib/server/claude/errors.ts";
import { baseRequest } from "#lib/server/claude/request.ts";
import { anthropicModelId, claudeClient, platformModelId, webToolsFor } from "#lib/server/providers/claude-clients.ts";
import { runChatModel, type ChatMessage } from "#lib/server/providers/chat.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import type { ProviderConfig } from "#lib/common/providers.ts";

/** How many times one turn is re-sent when a tool input couldn't be parsed or the connection dropped. */
const MAX_TURN_RETRIES = 2;

export interface AgentCallbacks {
  onText: (delta: string) => void;
  /** One line per tool call as it starts, for the run log. */
  onProgress: (line: string) => void;
  /** Each tool call once it's done, with its arguments and result. */
  onToolCall?: (call: ToolCallRecord) => void;
}

/** A short description of a tool call for the run log, such as `http_request GET https://…`. */
function describeCall(name: string, input: Record<string, unknown>): string {
  const detail = [input.method, input.url, input.action, input.repo, input.path, input.number, input.selector]
    .filter((v) => typeof v === "string" && v)
    .join(" ");
  return `${name}${detail ? ` ${detail}` : ""}`.slice(0, 160);
}

/**
 * Runs an Agent node: Claude works on the task over several turns, calling the node's tools, until it
 * answers or reaches the turn limit. The tools run in this app, under its network rules and secrets.
 */
export async function runAgent(
  config: AgentConfig,
  task: string,
  system: string,
  context: Omit<ToolContext, "config">,
  callbacks: AgentCallbacks,
): Promise<{ text: string; meta: Record<string, unknown> }> {
  if (!task.trim()) throw new Error("The task is empty.");
  const tools = await toolsFor(config, context.policy);
  const toolContext: ToolContext = { ...context, config };

  if (MOCK_CLAUDE) {
    const names = [...tools.map((t) => t.definition.name), ...(config.webSearch ? ["web_search"] : [])];
    callbacks.onProgress(`mock agent: would use ${names.join(", ") || "no tools"}`);
    const text = `[mock agent ${config.model}] ${task.slice(0, 200)}`;
    callbacks.onText(text);
    return { text, meta: { model: config.model, mock: true, turns: 1, toolCalls: [], outputTokens: 1 } };
  }

  const provider = await resolveProvider(config.provider);
  if (provider.kind === "claude-code") {
    return runAgentWithClaudeLogin(config, task, system, tools, toolContext, callbacks, describeCall);
  }
  if (provider.kind === "openai" || provider.kind === "gemini") {
    return runChatAgent(provider, config, task, system, tools, toolContext, callbacks);
  }

  const client = await claudeClient(provider, config.model, context.signal, () => context.policy);
  const toolDefinitions: Anthropic.Beta.BetaToolUnion[] = [
    ...tools.map((t) => t.definition),
    ...webToolsFor(provider.kind, config.webSearch, config.webFetch),
  ];
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: task }];
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  const toolCalls: ToolCallRecord[] = [];
  let container: string | undefined;
  let turns = 0;
  let retries = 0;
  let model: string;

  for (;;) {
    turns++;
    const lastTurn = turns >= config.maxTurns;
    const stream = client.beta.messages.stream(
      {
        ...baseRequest({ ...config, system, showThinking: false }, provider.kind === "anthropic"),
        model: platformModelId(provider.kind, config.model),
        messages,
        ...(toolDefinitions.length ? { tools: toolDefinitions } : {}),
        // On the last allowed turn, Claude has to answer instead of calling more tools.
        ...(lastTurn && toolDefinitions.length ? { tool_choice: { type: "none" as const } } : {}),
        ...(container ? { container } : {}),
        output_config: { effort: config.effort },
      },
      { signal: context.signal },
    );
    stream.on("text", callbacks.onText);

    let message: Anthropic.Beta.BetaMessage;
    try {
      message = await stream.finalMessage();
      retries = 0;
    } catch (err) {
      if (err instanceof Anthropic.APIError || context.signal.aborted) throw err;
      // A tool input that couldn't be parsed at all, or a dropped connection: re-send the same turn.
      if (retries++ < MAX_TURN_RETRIES) {
        turns--;
        continue;
      }
      throw new Error(`${(err as Error).message}\n\n${CREDENTIALS_HINT}`, { cause: err });
    }

    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;
    usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;
    usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
    container = message.container?.id ?? container;
    model = anthropicModelId(message.model);

    if (message.stop_reason === "refusal") {
      throw new Error(`Claude declined this task (category: ${message.stop_details?.category ?? "unspecified"}).`);
    }
    // Thinking blocks and tool calls go back exactly as they came.
    messages.push({ role: "assistant", content: message.content as Anthropic.Beta.BetaContentBlockParam[] });

    if (message.stop_reason === "pause_turn") continue; // a web tool's turn paused; the server resumes it

    const calls = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === "tool_use");
    if (message.stop_reason === "max_tokens" && calls.length > 0) {
      throw new Error("A tool call was cut off at Max tokens. Raise Max tokens per turn and run again.");
    }
    if (message.stop_reason !== "tool_use" || calls.length === 0) {
      const text = message.content
        .filter((b) => b.type === "text")
        .map((b) => b.text)
        .join("");
      return {
        text,
        meta: {
          model,
          ...(provider.kind === "anthropic" ? {} : { provider: provider.id, providerKind: provider.kind }),
          turns,
          toolCalls,
          stopReason: message.stop_reason,
          truncated: message.stop_reason === "max_tokens",
          inputTokens: usage.input,
          outputTokens: usage.output,
          cacheReadTokens: usage.cacheRead,
          cacheWriteTokens: usage.cacheWrite,
        },
      };
    }
    for (const call of calls) callbacks.onProgress(describeCall(call.name, call.input as Record<string, unknown>));
    // All of a turn's tool calls run at once, and their results go back together in one message.
    const results = await Promise.all(calls.map((call) => runToolCall(tools, call, toolContext)));
    for (const [i, r] of results.entries()) {
      const record = toolCallRecord(calls[i].name, r.ok, calls[i].input, String(r.result.content));
      toolCalls.push(record);
      callbacks.onToolCall?.(record);
    }
    const content: Anthropic.Beta.BetaContentBlockParam[] = results.map((r) => r.result);
    if (turns + 1 >= config.maxTurns) {
      content.push({
        type: "text",
        text: "That was the last tool turn. Give your final answer now, based on what you have.",
      });
    }
    messages.push({ role: "user", content });
  }
}

/**
 * The same loop for other model makers (OpenAI-compatible servers, Gemini): the node's tools as function
 * calls, run in this app under its network rules, until the model answers or the turn limit is reached.
 */
async function runChatAgent(
  provider: ProviderConfig,
  config: AgentConfig,
  task: string,
  system: string,
  tools: AgentTool[],
  toolContext: ToolContext,
  callbacks: AgentCallbacks,
): Promise<{ text: string; meta: Record<string, unknown> }> {
  const definitions = tools.map((t) => ({
    name: t.definition.name,
    description: t.definition.description ?? "",
    schema: t.definition.input_schema as Record<string, unknown>,
  }));
  const messages: ChatMessage[] = [{ role: "user", text: task }];
  const usage = { input: 0, output: 0 };
  const toolCalls: ToolCallRecord[] = [];
  for (let turns = 1; ; turns++) {
    const lastTurn = turns >= config.maxTurns;
    const reply = await runChatModel(
      provider,
      {
        model: config.model,
        system,
        maxTokens: config.maxTokens,
        messages,
        tools: definitions,
        noToolCalls: lastTurn,
      },
      callbacks.onText,
      toolContext.signal,
    );
    usage.input += reply.usage.input;
    usage.output += reply.usage.output;
    if (reply.stop === "refusal") throw new Error("The model declined this task.");
    if (reply.stop === "max_tokens" && reply.toolCalls.length) {
      throw new Error("A tool call was cut off at Max tokens. Raise Max tokens per turn and run again.");
    }
    if (reply.stop !== "tool_use" || !reply.toolCalls.length) {
      return {
        text: reply.text,
        meta: {
          model: reply.model,
          provider: provider.id,
          providerKind: provider.kind,
          turns,
          toolCalls,
          stopReason: reply.stop,
          truncated: reply.stop === "max_tokens",
          inputTokens: usage.input,
          outputTokens: usage.output,
        },
      };
    }
    messages.push({ role: "assistant", text: reply.text, toolCalls: reply.toolCalls, raw: reply.raw });
    for (const call of reply.toolCalls) callbacks.onProgress(describeCall(call.name, call.input));
    const results = await Promise.all(
      reply.toolCalls.map((call) =>
        runToolCall(tools, { type: "tool_use", id: call.id, name: call.name, input: call.input }, toolContext),
      ),
    );
    const content = results.map((r, i) => {
      const call = reply.toolCalls[i];
      const record = toolCallRecord(call.name, r.ok, call.input, String(r.result.content));
      toolCalls.push(record);
      callbacks.onToolCall?.(record);
      return { id: call.id, name: call.name, content: String(r.result.content), isError: !r.ok };
    });
    messages.push({ role: "tool", results: content });
    if (turns + 1 >= config.maxTurns) {
      messages.push({
        role: "user",
        text: "That was the last tool turn. Give your final answer now, based on what you have.",
      });
    }
  }
}
