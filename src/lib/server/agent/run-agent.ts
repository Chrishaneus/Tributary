import { totalEstimate } from "#lib/common/models/pricing.ts";
import type { ProviderConfig } from "#lib/common/providers";
import { toolCallRecord } from "#lib/common/runs/run-records.ts";
import type { AgentConfig } from "#lib/common/types";
import { runAgentWithClaudeLogin } from "#lib/server/agent/run-agent-login.ts";
import { runToolCall, toolsFor } from "#lib/server/agent/tools.ts";
import type {
  AgentCallbacks,
  ToolContext,
  AgentRun,
} from "#lib/server/agent/types.ts";
import { CREDENTIALS_HINT, refusalCategory } from "#lib/server/claude/errors.ts";
import { baseRequest } from "#lib/server/claude/request.ts";
import {
  addReplyUsage,
  addUsage,
  noUsage,
  usageMeta,
} from "#lib/server/claude/usage.ts";
import type { TextResult } from "#lib/server/engine/types.ts";
import { runChatModel } from "#lib/server/providers/chat.ts";
import {
  anthropicModelId,
  claudeClient,
  platformModelId,
  webToolsFor,
} from "#lib/server/providers/claude-clients.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import type { ChatMessage } from "#lib/server/providers/types.ts";
import { MOCK_CLAUDE } from "$app/env/private";
import Anthropic from "@anthropic-ai/sdk";

/** How many times one turn is re-sent when a tool input couldn't be parsed or the connection dropped. */
const MAX_TURN_RETRIES = 2;

/** A short description of a tool call for the run log, such as `http_request GET https://…`. */
function describeCall(
  name: string,
  input: Record<string, unknown>,
): string {
  const detail = [
    input.method,
    input.url,
    input.action,
    input.repo,
    input.path,
    input.number,
    input.selector,
    input.folder,
    input.text,
  ]
    .filter((text) => typeof text === "string" && text)
    .join(" ");
  return `${name}${detail ? ` ${detail}` : ""}`.slice(0, 160);
}

/** Sent with the results of the last turn that may call tools. */
const LAST_TOOL_TURN = "That was the last tool turn. Give your final answer now, based on what you have.";
const CUT_OFF_TOOL_CALL = "A tool call was cut off at Max tokens. Raise Max tokens per turn and run again.";

/**
 * Runs an Agent node: Claude works on the task over several turns, calling the node's tools, until it
 * answers or reaches the turn limit. The tools run in this app, under its network rules and secrets.
 */
export async function runAgent({
  config,
  task,
  system,
  context,
  callbacks,
}: {
  config: AgentConfig;
  task: string;
  system: string;
  context: Omit<ToolContext, "config">;
  callbacks: AgentCallbacks;
}): Promise<TextResult> {
  if (!task.trim()) {
    throw new Error("The task is empty.");
  }

  const tools = await toolsFor(config, context.policy);
  const toolContext: ToolContext = { ...context, config };
  const run: AgentRun = { config, task, system, tools, toolContext, callbacks, toolCalls: [] };
  if (MOCK_CLAUDE) {
    return runMockAgent(run);
  }

  const provider = await resolveProvider(config.provider);
  if (provider.kind === "claude-code") {
    return runAgentWithClaudeLogin({
      config,
      task,
      system,
      tools,
      context: toolContext,
      callbacks,
      describeCall,
    });
  }

  if (provider.kind === "openai" || provider.kind === "gemini") {
    return runChatAgent(run, provider);
  }

  return runClaudeAgent(run, provider);
}

async function runMockAgent({
  config,
  task,
  tools,
  toolContext,
  callbacks,
}: AgentRun): Promise<TextResult> {
  const names = [...tools.map((tool) => tool.definition.name), ...(config.webSearch ? ["web_search"] : [])];

  callbacks.onProgress(`mock agent: would use ${names.join(", ") || "no tools"}`);
  // With a repository it changes something, so the steps after it have a change to work on.
  await tools
    .find((tool) => tool.definition.name === "write_file")
    ?.run(
      {
        path: "mock-agent.txt",
        content: `${task.slice(0, 200)}\n`,
      },
      toolContext,
    );

  const text = `[mock agent ${config.model}] ${task.slice(0, 200)}`;

  callbacks.onText(text);
  return { text, meta: { model: config.model, mock: true, turns: 1, toolCalls: [], outputTokens: 1 } };
}

/** Runs all of a turn's tool calls at once, and records each with its result. */
async function runToolCalls(
  run: AgentRun,
  calls: Anthropic.Beta.BetaToolUseBlock[],
) {
  const { tools, toolContext, callbacks, toolCalls } = run;
  for (const call of calls) {
    callbacks.onProgress(describeCall(call.name, call.input as Record<string, unknown>));
  }

  const results = await Promise.all(calls.map((call) => runToolCall(tools, call, toolContext)));
  for (const [i, { ok, result }] of results.entries()) {
    const record = toolCallRecord({
      name: calls[i].name,
      ok,
      input: calls[i].input,
      result: String(result.content),
    });

    toolCalls.push(record);
    callbacks.onToolCall?.(record);
  }

  return results;
}

/** The agent on Claude through Anthropic's Messages API, on Anthropic's own servers or a cloud. */
async function runClaudeAgent(
  run: AgentRun,
  provider: ProviderConfig,
): Promise<TextResult> {
  const { config, task, toolContext, toolCalls } = run;
  const client = await claudeClient({
    provider,
    model: config.model,
    signal: toolContext.signal,
    policy: () => toolContext.policy,
  });
  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: task }];
  const usage = noUsage();
  let container: string | undefined;

  for (let turns = 1; ; turns++) {
    const request = claudeRequest(run, provider, {
      messages,
      container,
      lastTurn: turns >= config.maxTurns,
    });
    const message = await sendTurn(run, client, request);

    addUsage(usage, message.usage);
    container = message.container?.id ?? container;

    if (message.stop_reason === "refusal") {
      throw new Error(`Claude declined this task (category: ${refusalCategory(message)}).`);
    }

    // Thinking blocks and tool calls go back exactly as they came.
    messages.push({
      role: "assistant",
      content: message.content as Anthropic.Beta.BetaContentBlockParam[],
    });

    if (message.stop_reason === "pause_turn") {
      continue;
    } // a web tool's turn paused; the server resumes it

    const calls = message.content.filter(
      (block): block is Anthropic.Beta.BetaToolUseBlock => block.type === "tool_use",
    );
    if (message.stop_reason === "max_tokens" && calls.length > 0) {
      throw new Error(CUT_OFF_TOOL_CALL);
    }

    if (message.stop_reason !== "tool_use" || calls.length === 0) {
      return {
        text: textOf(message),
        meta: {
          model: anthropicModelId(message.model),
          ...(provider.kind === "anthropic" ? {} : { provider: provider.id, providerKind: provider.kind }),
          turns,
          toolCalls,
          stopReason: message.stop_reason,
          truncated: message.stop_reason === "max_tokens",
          ...usageMeta(usage),
        },
      };
    }

    // The results go back together in one message.
    const results = await runToolCalls(run, calls);
    const content: Anthropic.Beta.BetaContentBlockParam[] = results.map((result) => result.result);
    if (turns + 1 >= config.maxTurns) {
      content.push({
        type: "text",
        text: LAST_TOOL_TURN,
      });
    }

    messages.push({
      role: "user",
      content,
    });
  }
}

const textOf = (message: Anthropic.Beta.BetaMessage) =>
  message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

/** The request for one turn: the conversation so far, with the node's tools and Claude's web tools. */
function claudeRequest(
  {
    config,
    system,
    tools,
  }: AgentRun,
  provider: ProviderConfig,
  turn: {
    messages: Anthropic.Beta.BetaMessageParam[];
    container: string | undefined;
    lastTurn: boolean;
  },
) {
  const definitions: Anthropic.Beta.BetaToolUnion[] = [
    ...tools.map((tool) => tool.definition),
    ...webToolsFor(provider.kind, config.webSearch, config.webFetch),
  ];
  return {
    ...baseRequest(
      {
        ...config,
        system,
        showThinking: false,
      },
      provider.kind === "anthropic",
    ),
    model: platformModelId(provider.kind, config.model),
    messages: turn.messages,
    ...(definitions.length ? { tools: definitions } : {}),
    // On the last allowed turn, Claude has to answer instead of calling more tools.
    ...(turn.lastTurn && definitions.length ? { tool_choice: { type: "none" as const } } : {}),
    ...(turn.container ? { container: turn.container } : {}),
    output_config: { effort: config.effort },
  };
}

/** Sends one turn and streams its text, sending it again if a tool input couldn't be parsed or the connection dropped. */
async function sendTurn(
  {
    toolContext,
    callbacks,
  }: AgentRun,
  client: Awaited<ReturnType<typeof claudeClient>>,
  request: ReturnType<typeof claudeRequest>,
): Promise<Anthropic.Beta.BetaMessage> {
  const { signal } = toolContext;
  for (let retries = 0; ; retries++) {
    const stream = client.beta.messages.stream(request, { signal });

    stream.on("text", callbacks.onText);

    try {
      return await stream.finalMessage();
    } catch (error) {
      if (error instanceof Anthropic.APIError || signal.aborted) {
        throw error;
      }

      if (retries >= MAX_TURN_RETRIES) {
        throw new Error(`${(error as Error).message}\n\n${CREDENTIALS_HINT}`, { cause: error });
      }
    }
  }
}

/**
 * The same loop for other model makers (OpenAI-compatible servers, Gemini): the node's tools as function
 * calls, run in this app under its network rules, until the model answers or the turn limit is reached.
 */
async function runChatAgent(
  run: AgentRun,
  provider: ProviderConfig,
): Promise<TextResult> {
  const { config, task, system, tools, toolContext, callbacks, toolCalls } = run;
  const definitions = tools.map((tool) => ({
    name: tool.definition.name,
    description: tool.definition.description ?? "",
    schema: tool.definition.input_schema as Record<string, unknown>,
  }));

  const messages: ChatMessage[] = [{ role: "user", text: task }];
  const usage = noUsage();
  const costs: { estimatedCostUsd?: number }[] = [];

  for (let turns = 1; ; turns++) {
    const request = {
      model: config.model,
      system,
      maxTokens: config.maxTokens,
      messages,
      tools: definitions,
      noToolCalls: turns >= config.maxTurns,
      effort: config.effort,
    };

    const reply = await runChatModel({
      provider,
      request,
      onText: callbacks.onText,
      signal: toolContext.signal,
    });

    addReplyUsage(usage, reply.usage);
    costs.push({ estimatedCostUsd: reply.cost });

    if (reply.stop === "refusal") {
      throw new Error("The model declined this task.");
    }

    if (reply.stop === "max_tokens" && reply.toolCalls.length) {
      throw new Error(CUT_OFF_TOOL_CALL);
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
          ...usageMeta(usage),
          ...totalEstimate(costs),
        },
      };
    }

    messages.push({
      role: "assistant",
      text: reply.text,
      toolCalls: reply.toolCalls,
      raw: reply.raw,
    });
    const calls = reply.toolCalls.map(({ id, name, input }) => ({ type: "tool_use" as const, id, name, input }));
    const results = await runToolCalls(run, calls);

    messages.push({
      role: "tool",
      results: results.map(({ ok, result }, i) => ({
        id: calls[i].id,
        name: calls[i].name,
        content: String(result.content),
        isError: !ok,
      })),
    });

    if (turns + 1 >= config.maxTurns) {
      messages.push({
        role: "user",
        text: LAST_TOOL_TURN,
      });
    }
  }
}
