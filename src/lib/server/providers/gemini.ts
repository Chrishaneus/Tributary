// Google's Gemini API (generativelanguage.googleapis.com, v1beta), with an API key from Google AI Studio.
// Request and reply fields checked against Google's API reference in January 2027.
import { readText } from "#lib/server/http-reply.ts";
import { guardedFetch, requireSecret } from "#lib/server/security";
import { failure, PROVIDER_POLICY, readEvents } from "#lib/server/providers/chat.ts";
import type { ChatReply, ChatRequest, ChatRun, ChatToolCall } from "#lib/server/providers/types.ts";
import { noUsage } from "#lib/server/claude/usage.ts";
import type { ProviderConfig } from "#lib/common/providers";

const API = "https://generativelanguage.googleapis.com/v1beta";
const name = (provider: ProviderConfig) => provider.label || provider.id;
const modelPath = (model: string) => `models/${encodeURIComponent(model.replace(/^models\//, ""))}`;

function headers(provider: ProviderConfig): Record<string, string> {
  return {
    "content-type": "application/json",
    "x-goog-api-key": requireSecret(provider.apiKeySecret, "Gemini API key"),
  };
}

interface Part {
  text?: string;
  thought?: boolean;
  functionCall?: {
    id?: string;
    name: string;
    args?: Record<string, unknown>;
  };
  [key: string]: unknown;
}

function contentsFor(request: ChatRequest): unknown[] {
  return request.messages.map((message) => {
    if (message.role === "user") {
      return { role: "user", parts: [{ text: message.text }] };
    }

    if (message.role === "assistant") {
      // The model's parts go back exactly as they came, with their thought signatures.
      return (
        message.raw ?? {
          role: "model",
          parts: [
            ...(message.text ? [{ text: message.text }] : []),
            ...message.toolCalls.map((call) => ({ functionCall: { id: call.id, name: call.name, args: call.input } })),
          ],
        }
      );
    }

    return {
      role: "user",
      parts: message.results.map((result) => ({
        functionResponse: {
          ...(result.id.startsWith("gemini_") ? {} : { id: result.id }),
          name: result.name,
          response: result.isError ? { error: result.content } : { result: result.content },
        },
      })),
    };
  });
}

/** Finish reasons that mean Gemini declined, rather than finished or ran out of room. */
const DECLINED = new Set(["SAFETY", "RECITATION", "BLOCKLIST", "PROHIBITED_CONTENT", "SPII", "LANGUAGE"]);

function stopReason(
  finish: string,
  usesTools: boolean,
): ChatReply["stop"] {
  if (finish === "MAX_TOKENS") {
    return "max_tokens";
  }

  if (DECLINED.has(finish)) {
    return "refusal";
  }

  return usesTools ? "tool_use" : "end_turn";
}

/** One event of a streamed reply. */
interface Chunk {
  candidates?: {
    content?: { parts?: Part[] };
    finishReason?: string;
  }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: {
    /** All of the prompt, its cached part included. */
    promptTokenCount?: number;
    cachedContentTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
  modelVersion?: string;
  error?: { message?: string };
}

function parseChunk(data: string): Chunk | null {
  try {
    return JSON.parse(data) as Chunk;
  } catch {
    return null;
  }
}

function requestBody(request: ChatRequest) {
  // Sent only when asked for: models that don't think refuse these settings.
  const thinkingConfig = {
    ...(request.effort ? { thinkingLevel: request.effort.toUpperCase() } : {}),
    ...(request.showThinking ? { includeThoughts: true } : {}),
  };

  return {
    ...(request.system.trim() ? { systemInstruction: { parts: [{ text: request.system }] } } : {}),
    contents: contentsFor(request),
    ...(request.tools?.length
      ? {
          tools: [
            {
              functionDeclarations: request.tools.map((tool) => ({
                name: tool.name,
                description: tool.description,
                parametersJsonSchema: tool.schema,
              })),
            },
          ],
          ...(request.noToolCalls ? { toolConfig: { functionCallingConfig: { mode: "NONE" } } } : {}),
        }
      : {}),
    generationConfig: {
      maxOutputTokens: request.maxTokens,
      ...(request.schema ? { responseMimeType: "application/json", responseJsonSchema: request.schema } : {}),
      ...(Object.keys(thinkingConfig).length ? { thinkingConfig } : {}),
    },
  };
}

/** Reads a streamed reply to its end, passing its text and thinking on as they arrive. */
async function readReply(
  response: Response,
  {
    provider,
    request,
    onText,
    onThinking,
  }: ChatRun,
): Promise<ChatReply> {
  const parts: Part[] = [];
  let text = "";
  let finish = "";
  let blocked = "";
  let model = request.model;
  const usage = noUsage();

  await readEvents(response, (data) => {
    const chunk = parseChunk(data);
    if (!chunk) {
      return;
    }

    if (chunk.error) {
      throw new Error(`${name(provider)}: ${chunk.error.message ?? "the stream failed"}`);
    }

    if (chunk.modelVersion) {
      model = chunk.modelVersion;
    }

    if (chunk.promptFeedback?.blockReason) {
      blocked = chunk.promptFeedback.blockReason;
    }

    if (chunk.usageMetadata) {
      usage.cacheRead = chunk.usageMetadata.cachedContentTokenCount ?? usage.cacheRead;
      usage.input = Math.max(0, (chunk.usageMetadata.promptTokenCount ?? 0) - usage.cacheRead);
      usage.output = (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0);
    }

    const candidate = chunk.candidates?.[0];
    for (const part of candidate?.content?.parts ?? []) {
      parts.push(part);
      if (typeof part.text !== "string") {
        continue;
      }

      if (part.thought) {
        onThinking?.(part.text);
      } else {
        text += part.text;
        onText(part.text);
      }
    }

    if (candidate?.finishReason) {
      finish = candidate.finishReason;
    }
  });

  if (blocked) {
    return { text: "", toolCalls: [], stop: "refusal", usage, model };
  }

  const toolCalls: ChatToolCall[] = parts
    .filter((part) => part.functionCall)
    .map((part, i) => ({
      // Older models give no call id; the reply then matches by name.
      id: part.functionCall!.id ?? `gemini_${i}`,
      name: part.functionCall!.name,
      input: part.functionCall!.args ?? {},
    }));

  const stop = stopReason(finish, toolCalls.length > 0);

  return { text, toolCalls, stop, usage, model, raw: { role: "model", parts } };
}

export async function chatGemini(run: ChatRun): Promise<ChatReply> {
  const { provider, request, signal } = run;
  const response = await guardedFetch(
    `${API}/${modelPath(request.model)}:streamGenerateContent?alt=sse`,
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

interface GeminiModel {
  name: string;
  displayName?: string;
  outputTokenLimit?: number;
  supportedGenerationMethods?: string[];
  /** Whether it can think. */
  thinking?: boolean;
}

/** The models the key can use, with the methods each supports. */
export async function listGeminiModels(
  provider: ProviderConfig,
  signal: AbortSignal,
): Promise<GeminiModel[]> {
  const models: GeminiModel[] = [];
  let pageToken = "";
  do {
    const response = await guardedFetch(
      `${API}/models?pageSize=1000${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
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

    const data = JSON.parse(await readText(response)) as {
      models?: GeminiModel[];
      nextPageToken?: string;
    };

    models.push(...(data.models ?? []));
    pageToken = data.nextPageToken ?? "";
  } while (pageToken);

  return models;
}

/** Gemini takes at most 100 texts in one batch. */
const EMBED_BATCH = 100;

/** Embeddings of `texts`, in order. */
export async function embedGemini({
  provider,
  model,
  texts,
  taskType,
  signal,
}: {
  provider: ProviderConfig;
  model: string;
  texts: string[];
  taskType: "RETRIEVAL_QUERY" | "RETRIEVAL_DOCUMENT";
  signal: AbortSignal;
}): Promise<{
  vectors: number[][];
  tokens: number;
}> {
  const vectors: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    const batch = texts.slice(i, i + EMBED_BATCH);
    const response = await guardedFetch(
      `${API}/${modelPath(model)}:batchEmbedContents`,
      {
        method: "POST",
        headers: headers(provider),
        body: JSON.stringify({
          requests: batch.map((text) => ({ model: modelPath(model), content: { parts: [{ text }] }, taskType })),
        }),
        signal,
      },
      PROVIDER_POLICY,
    );
    if (!response.ok) {
      throw await failure(response, name(provider));
    }

    const data = JSON.parse(await readText(response)) as { embeddings?: { values: number[] }[] };

    vectors.push(...(data.embeddings ?? []).map((embedding) => embedding.values));
  }

  return { vectors, tokens: 0 };
}
