// OpenAI-compatible APIs: OpenAI itself, and servers that offer the same Chat Completions API, such as
// Ollama, LM Studio, vLLM and OpenRouter.
import { readText } from "#lib/server/http-reply.ts";
import { guardedFetch, requireSecret } from "#lib/server/security";
import { failure, PROVIDER_POLICY, readEvents } from "#lib/server/providers/chat.ts";
import type { ChatReply, ChatRequest, ChatToolCall } from "#lib/server/providers/types.ts";
import type { ProviderConfig } from "#lib/common/providers";

const base = (provider: ProviderConfig) => (provider.baseUrl ?? "").trim().replace(/\/+$/, "");
const name = (provider: ProviderConfig) => provider.label || provider.id;

function headers(provider: ProviderConfig): Record<string, string> {
  const key = provider.apiKeySecret ? requireSecret(provider.apiKeySecret, "API key") : "";
  return { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) };
}

/** Whether a JSON Schema already meets OpenAI's strict mode: every object closed, every property required. */
function strictable(schema: unknown): boolean {
  if (typeof schema !== "object" || schema === null) {
    return true;
  }

  const shape = schema as Record<string, unknown>;
  if (shape.type === "object" || shape.properties) {
    const props = Object.keys((shape.properties as object) ?? {});
    const required = (shape.required as string[]) ?? [];
    if (shape.additionalProperties !== false || props.some((name) => !required.includes(name))) {
      return false;
    }
  }

  return Object.values(shape).every((entry) => {
    if (Array.isArray(entry)) {
      return entry.every(strictable);
    }

    return typeof entry === "object" ? strictable(entry) : true;
  });
}

function messagesFor(request: ChatRequest): unknown[] {
  const out: unknown[] = request.system.trim() ? [{ role: "system", content: request.system }] : [];
  for (const message of request.messages) {
    if (message.role === "user") {
      out.push({
        role: "user",
        content: message.text,
      });
    } else if (message.role === "assistant") {
      out.push(
        message.raw ?? {
          role: "assistant",
          content: message.text || null,
          ...(message.toolCalls.length
            ? {
                tool_calls: message.toolCalls.map((call) => ({
                  id: call.id,
                  type: "function",
                  function: { name: call.name, arguments: JSON.stringify(call.input) },
                })),
              }
            : {}),
        },
      );
    } else {
      for (const result of message.results) {
        out.push({
          role: "tool",
          tool_call_id: result.id,
          content: result.content,
        });
      }
    }
  }

  return out;
}

function stopReason(
  finish: string,
  usesTools: boolean,
): ChatReply["stop"] {
  if (finish === "length") {
    return "max_tokens";
  }

  if (finish === "content_filter") {
    return "refusal";
  }

  return usesTools ? "tool_use" : "end_turn";
}

/** One event of a streamed reply. */
interface Chunk {
  model?: string;
  choices?: {
    delta?: {
      content?: string | null;
      tool_calls?: {
        index: number;
        id?: string;
        function?: {
          name?: string;
          arguments?: string;
        };
      }[];
    };
    finish_reason?: string | null;
  }[];
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
  } | null;
  error?: { message?: string };
}

/** A tool call as it's streamed: its arguments come in pieces. */
interface PartialCall {
  id: string;
  name: string;
  args: string;
}

function parseChunk(data: string): Chunk | null {
  try {
    return JSON.parse(data) as Chunk;
  } catch {
    return null;
  }
}

/** The request as the Chat Completions API takes it. */
function requestBody(
  request: ChatRequest,
  url: string,
) {
  // OpenAI's own API wants max_completion_tokens; compatible servers know max_tokens.
  const isOpenAI = /^https:\/\/api\.openai\.com\//.test(url);
  return {
    model: request.model,
    messages: messagesFor(request),
    stream: true,
    stream_options: { include_usage: true },
    [isOpenAI ? "max_completion_tokens" : "max_tokens"]: request.maxTokens,
    ...(request.tools?.length
      ? {
          tools: request.tools.map((tool) => ({
            type: "function",
            function: { name: tool.name, description: tool.description, parameters: tool.schema },
          })),
          ...(request.noToolCalls ? { tool_choice: "none" } : {}),
        }
      : {}),
    ...(request.schema
      ? {
          response_format: {
            type: "json_schema",
            json_schema: { name: "output", schema: request.schema, strict: strictable(request.schema) },
          },
        }
      : {}),
  };
}

function toolCallsFrom(calls: PartialCall[]): ChatToolCall[] {
  return calls.filter(Boolean).map((call, i) => {
    let input: Record<string, unknown>;
    try {
      input = call.args.trim() ? JSON.parse(call.args) : {};
    } catch {
      // Passed on as it came; the tool's input check says what's wrong.
      input = { _unparsed: call.args };
    }

    return { id: call.id || `call_${i}`, name: call.name, input };
  });
}

/** Reads a streamed reply to its end, passing its text on as it arrives. */
async function readReply({
  response,
  provider,
  requestedModel,
  onText,
}: {
  response: Response;
  provider: ProviderConfig;
  requestedModel: string;
  onText: (delta: string) => void;
}): Promise<ChatReply> {
  let text = "";
  let model = requestedModel;
  let finish = "";
  const usage = { input: 0, output: 0 };
  const calls: PartialCall[] = [];

  await readEvents(response, (data) => {
    if (data === "[DONE]") {
      return;
    }

    const chunk = parseChunk(data);
    if (!chunk) {
      return;
    }

    if (chunk.error) {
      throw new Error(`${name(provider)}: ${chunk.error.message ?? "the stream failed"}`);
    }

    if (chunk.model) {
      model = chunk.model;
    }

    if (chunk.usage) {
      usage.input = chunk.usage.prompt_tokens ?? usage.input;
      usage.output = chunk.usage.completion_tokens ?? usage.output;
    }

    const choice = chunk.choices?.[0];
    if (!choice) {
      return;
    }

    if (choice.delta?.content) {
      text += choice.delta.content;
      onText(choice.delta.content);
    }

    for (const call of choice.delta?.tool_calls ?? []) {
      const entry = (calls[call.index] ??= { id: "", name: "", args: "" });
      if (call.id) {
        entry.id = call.id;
      }

      if (call.function?.name) {
        entry.name += call.function.name;
      }

      if (call.function?.arguments) {
        entry.args += call.function.arguments;
      }
    }

    if (choice.finish_reason) {
      finish = choice.finish_reason;
    }
  });

  const toolCalls = toolCallsFrom(calls);

  return { text, toolCalls, stop: stopReason(finish, toolCalls.length > 0), usage, model };
}

export async function chatOpenAI({
  provider,
  request,
  onText,
  signal,
}: {
  provider: ProviderConfig;
  request: ChatRequest;
  onText: (delta: string) => void;
  signal: AbortSignal;
}): Promise<ChatReply> {
  const url = `${base(provider)}/chat/completions`;
  const response = await guardedFetch(
    url,
    {
      method: "POST",
      headers: headers(provider),
      body: JSON.stringify(requestBody(request, url)),
      signal,
    },
    PROVIDER_POLICY,
  );
  if (!response.ok) {
    throw await failure(response, name(provider));
  }

  return readReply({
    response,
    provider,
    requestedModel: request.model,
    onText,
  });
}

/** Model ids the server offers for chat (embedding, speech and image models are left out). */
export async function listOpenAIModels(
  provider: ProviderConfig,
  signal: AbortSignal,
): Promise<string[]> {
  const response = await guardedFetch(
    `${base(provider)}/models`,
    {
      method: "GET",
      headers: headers(provider),
      signal,
    },
    PROVIDER_POLICY,
  );
  if (!response.ok) {
    throw await failure(response, name(provider));
  }

  const data = JSON.parse(await readText(response)) as { data?: { id: string }[] };

  return (data.data ?? []).map((model) => model.id);
}

/** Names of models that don't chat. */
const OTHER_MODEL = /embed|tts|whisper|dall-e|moderation|image|audio|realtime|transcribe|speech/i;

export const isChatModelId = (id: string) => !OTHER_MODEL.test(id);

/** Embeddings of `texts`, in order, with the tokens used. */
export async function embedOpenAI({
  provider,
  model,
  texts,
  signal,
}: {
  provider: ProviderConfig;
  model: string;
  texts: string[];
  signal: AbortSignal;
}): Promise<{
  vectors: number[][];
  tokens: number;
}> {
  const response = await guardedFetch(
    `${base(provider)}/embeddings`,
    {
      method: "POST",
      headers: headers(provider),
      body: JSON.stringify({
        model,
        input: texts,
      }),
      signal,
    },
    PROVIDER_POLICY,
  );
  if (!response.ok) {
    throw await failure(response, name(provider));
  }

  const data = JSON.parse(await readText(response)) as {
    data?: {
      index: number;
      embedding: number[];
    }[];
    usage?: { prompt_tokens?: number };
  };

  const vectors: number[][] = [];
  for (const item of data.data ?? []) {
    vectors[item.index] = item.embedding;
  }

  return { vectors, tokens: data.usage?.prompt_tokens ?? 0 };
}
