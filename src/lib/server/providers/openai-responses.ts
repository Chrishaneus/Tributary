// OpenAI's Responses API, used for OpenAI itself: its newest models call functions only here, and only here
// does it stream summaries of a model's reasoning. Nothing is stored at OpenAI; a conversation goes back whole
// each turn. Fields checked against OpenAI's SDK and API reference in January 2027.
import { guardedFetch } from "#lib/server/security";
import { failure, PROVIDER_POLICY, readEvents } from "#lib/server/providers/chat.ts";
import { base, headers, name, parseArguments, strictable } from "#lib/server/providers/openai.ts";
import { noUsage } from "#lib/server/claude/usage.ts";
import type { ChatReply, ChatRequest, ChatRun } from "#lib/server/providers/types.ts";

/** One item of a reply: a message, a function call, or reasoning (encrypted, to send back). */
interface OutputItem {
  type: string;
  call_id?: string;
  name?: string;
  arguments?: string;
  [key: string]: unknown;
}

/** A reply's state, as the events that end it give it. */
interface ResponseState {
  model?: string;
  incomplete_details?: { reason?: string } | null;
  error?: { message?: string } | null;
  usage?: {
    input_tokens?: number;
    input_tokens_details?: {
      cached_tokens?: number;
      cache_write_tokens?: number;
    };
    output_tokens?: number;
  } | null;
}

/** One event of a streamed reply. */
interface StreamEvent {
  type?: string;
  delta?: string;
  summary_index?: number;
  item?: OutputItem;
  response?: ResponseState;
  message?: string;
}

/** The conversation as input items. The model's own items go back exactly as they came, reasoning included. */
function inputFor(request: ChatRequest): unknown[] {
  return request.messages.flatMap((message): unknown[] => {
    if (message.role === "user") {
      return [{ role: "user", content: message.text }];
    }

    if (message.role === "tool") {
      return message.results.map((result) => ({
        type: "function_call_output",
        call_id: result.id,
        output: result.content,
      }));
    }

    if (Array.isArray(message.raw)) {
      return message.raw;
    }

    return [
      ...(message.text ? [{ role: "assistant", content: message.text }] : []),
      ...message.toolCalls.map((call) => ({
        type: "function_call",
        call_id: call.id,
        name: call.name,
        arguments: JSON.stringify(call.input),
      })),
    ];
  });
}

/** The request as the Responses API takes it. */
function requestBody(request: ChatRequest) {
  const reasoning = {
    ...(request.effort ? { effort: request.effort } : {}),
    ...(request.showThinking ? { summary: "auto" } : {}),
  };

  return {
    model: request.model,
    ...(request.system.trim() ? { instructions: request.system } : {}),
    input: inputFor(request),
    stream: true,
    store: false,
    max_output_tokens: request.maxTokens,
    ...(Object.keys(reasoning).length ? { reasoning } : {}),
    ...(request.tools?.length
      ? {
          tools: request.tools.map((tool) => ({
            type: "function",
            name: tool.name,
            description: tool.description,
            parameters: tool.schema,
            // Left out, OpenAI would try strict mode, which makes optional fields required.
            strict: false,
          })),
          ...(request.noToolCalls ? { tool_choice: "none" } : {}),
        }
      : {}),
    ...(request.schema
      ? {
          text: {
            format: {
              type: "json_schema",
              name: "output",
              schema: request.schema,
              strict: strictable(request.schema),
            },
          },
        }
      : {}),
  };
}

function parseEvent(data: string): StreamEvent | null {
  try {
    return JSON.parse(data) as StreamEvent;
  } catch {
    return null;
  }
}

/** The reply's tokens, with cached input counted apart (OpenAI's input count includes it). */
function usageOf(usage: ResponseState["usage"]): ChatReply["usage"] {
  const cacheRead = usage?.input_tokens_details?.cached_tokens ?? 0;
  const cacheWrite = usage?.input_tokens_details?.cache_write_tokens ?? 0;

  return {
    input: Math.max(0, (usage?.input_tokens ?? 0) - cacheRead - cacheWrite),
    output: usage?.output_tokens ?? 0,
    cacheRead,
    cacheWrite,
  };
}

/** Why a reply that didn't complete stopped. Throws for a reason that isn't the request's own limit. */
function incompleteStop(
  reason: string,
  provider: string,
): ChatReply["stop"] {
  if (reason === "max_output_tokens") {
    return "max_tokens";
  }

  if (reason === "content_filter") {
    return "refusal";
  }

  throw new Error(`${provider} stopped before the answer was complete (${reason || "no reason given"}).`);
}

/** Reads a streamed reply to its end, passing its text and reasoning summary on as they arrive. */
async function readReply(
  response: Response,
  {
    provider,
    request,
    onText,
    onThinking,
  }: ChatRun,
): Promise<ChatReply> {
  const items: OutputItem[] = [];
  let text = "";
  let model = request.model;
  let usage = noUsage();
  let stop: ChatReply["stop"] | undefined;
  let refused = false;
  let summaries = 0;

  const addText = (delta = "") => {
    text += delta;
    onText(delta);
  };

  const finish = (state: ResponseState = {}) => {
    model = state.model ?? model;
    usage = usageOf(state.usage);
  };

  await readEvents(response, (data) => {
    const event = parseEvent(data);
    switch (event?.type) {
      case "response.output_text.delta":
        addText(event.delta);
        break;
      case "response.refusal.delta":
        refused = true;
        addText(event.delta);
        break;
      case "response.reasoning_summary_part.added":
        // A summary comes in parts, each a paragraph of its own.
        if (summaries++ > 0) {
          onThinking?.("\n\n");
        }

        break;
      case "response.reasoning_summary_text.delta":
        onThinking?.(event.delta ?? "");
        break;
      case "response.output_item.done":
        if (event.item) {
          items.push(event.item);
        }

        break;
      case "response.completed":
        finish(event.response);
        stop = "end_turn";
        break;
      case "response.incomplete":
        finish(event.response);
        stop = incompleteStop(event.response?.incomplete_details?.reason ?? "", name(provider));
        break;
      case "response.failed":
        throw new Error(`${name(provider)}: ${event.response?.error?.message ?? "the request failed"}`);
      case "error":
        throw new Error(`${name(provider)}: ${event.message ?? "the stream failed"}`);
    }
  });

  if (!stop) {
    throw new Error(`${name(provider)}'s reply ended before it was complete.`);
  }

  const toolCalls = items
    .filter((item) => item.type === "function_call")
    .map((item, i) => ({
      id: item.call_id ?? `call_${i}`,
      name: item.name ?? "",
      input: parseArguments(item.arguments ?? ""),
    }));

  if (stop === "end_turn" && refused) {
    stop = "refusal";
  } else if (stop === "end_turn" && toolCalls.length) {
    stop = "tool_use";
  }

  return { text, toolCalls, stop, usage, model, raw: items };
}

export async function respondOpenAI(run: ChatRun): Promise<ChatReply> {
  const { provider, request, signal } = run;
  const response = await guardedFetch(
    `${base(provider)}/responses`,
    {
      method: "POST",
      headers: headers(provider),
      body: JSON.stringify(requestBody(request)),
      signal,
    },
    PROVIDER_POLICY,
  );
  if (!response.ok) {
    throw await failure(response, name(provider));
  }

  return readReply(response, run);
}
