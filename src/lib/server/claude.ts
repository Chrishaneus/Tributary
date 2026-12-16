import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_API_KEY, MOCK_CLAUDE } from "$app/env/private";
import { checkJsonSchema } from "#lib/json.ts";
import { BUILTIN_MODELS, type ModelList } from "#lib/models.ts";
import type { ClaudeConfig } from "#lib/types.ts";

let client: Anthropic | undefined;

/**
 * Creates the client on first use. A key in .env (read by SvelteKit) wins; otherwise the SDK
 * resolves credentials itself: ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile.
 */
function getClient(): Anthropic {
  client ??= new Anthropic(ANTHROPIC_API_KEY ? { apiKey: ANTHROPIC_API_KEY } : {});
  return client;
}

// Models that accept the server-side refusal fallback (`fallbacks: "default"`).
const FALLBACK_MODELS = new Set([
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
]);

const CREDENTIALS_HINT =
  "To connect Claude: run `ant auth login`, or set ANTHROPIC_API_KEY in .env, then restart the server.";

export interface ClaudeResult {
  text: string;
  meta: Record<string, unknown>;
}

/**
 * Runs one Claude step. Streams text through `onText` and returns the final text.
 * Adaptive thinking is on; how much the model thinks is set by `effort`.
 */
export async function runClaude(
  config: ClaudeConfig,
  prompt: string,
  system: string,
  onText: (delta: string) => void,
  signal: AbortSignal,
  onThinking: (delta: string) => void = () => {},
): Promise<ClaudeResult> {
  const schema = config.outputFormat === "json" ? parseSchemaOrThrow(config.jsonSchema) : undefined;
  if (MOCK_CLAUDE) return runMock(config, prompt, schema, onText, onThinking, signal);

  const useFallback = FALLBACK_MODELS.has(config.model);

  const stream = getClient().beta.messages.stream(
    {
      model: config.model,
      max_tokens: config.maxTokens,
      // The system prompt is the part that repeats across runs, so it's marked for caching. Prompts
      // shorter than the model's minimum cacheable length are simply not cached.
      ...(system.trim()
        ? { system: [{ type: "text" as const, text: system, cache_control: { type: "ephemeral" as const } }] }
        : {}),
      messages: [{ role: "user", content: prompt }],
      // Thinking text is omitted by default; "summarized" returns a readable summary to stream.
      thinking: { type: "adaptive", ...(config.showThinking ? { display: "summarized" as const } : {}) },
      output_config: {
        effort: config.effort,
        ...(schema ? { format: { type: "json_schema" as const, schema } } : {}),
      },
      ...(useFallback
        ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
        : {}),
    },
    { signal },
  );

  stream.on("text", onText);
  if (config.showThinking) stream.on("thinking", (delta) => onThinking(delta));
  let message;
  try {
    message = await stream.finalMessage();
  } catch (err) {
    // The SDK raises a plain Error (not an APIError) when it finds no credentials at all.
    if (!(err instanceof Anthropic.APIError) && !signal.aborted) {
      throw new Error(`${(err as Error).message}\n\n${CREDENTIALS_HINT}`);
    }
    throw err;
  }

  if (message.stop_reason === "refusal") {
    const category = message.stop_details?.category ?? "unspecified";
    throw new Error(`Claude declined this request (category: ${category}).`);
  }

  const text = message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  if (schema && message.stop_reason !== "max_tokens") {
    try {
      JSON.parse(text);
    } catch {
      throw new Error("Claude's reply was not valid JSON.");
    }
  }

  const fallbacks = fallbacksIn(message.content);

  return {
    text,
    meta: {
      model: message.model,
      ...(fallbacks.length ? { fallbacks } : {}),
      stopReason: message.stop_reason,
      truncated: message.stop_reason === "max_tokens",
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
      cacheReadTokens: message.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: message.usage.cache_creation_input_tokens ?? 0,
    },
  };
}

function parseSchemaOrThrow(text: string): Record<string, unknown> {
  const { schema, problems } = checkJsonSchema(text);
  if (!schema || problems.length) throw new Error(problems[0] ?? "The JSON schema is not valid.");
  return schema;
}

/** Builds a placeholder value that matches a JSON Schema: the first enum value, empty text, 0, and so on. */
function sampleFor(schema: unknown): unknown {
  if (typeof schema !== "object" || schema === null) return null;
  const s = schema as Record<string, unknown>;
  if (Array.isArray(s.enum)) return s.enum[0];
  switch (s.type) {
    case "object":
      return Object.fromEntries(
        Object.entries((s.properties as Record<string, unknown>) ?? {}).map(([k, v]) => [k, sampleFor(v)]),
      );
    case "array":
      return [];
    case "string":
      return "mock";
    case "number":
    case "integer":
      return 0;
    case "boolean":
      return false;
    default:
      return null;
  }
}

/** Fake Claude for demos and tests: streams a short reply that quotes the prompt, or sample JSON. */
async function runMock(
  config: ClaudeConfig,
  prompt: string,
  schema: Record<string, unknown> | undefined,
  onText: (delta: string) => void,
  onThinking: (delta: string) => void,
  signal: AbortSignal,
): Promise<ClaudeResult> {
  if (config.showThinking) onThinking("Mock thinking: reading the prompt and planning a short reply.");
  const text = schema ? JSON.stringify(sampleFor(schema)) : `[mock ${config.model}] ${prompt.slice(0, 200)}`;
  for (const word of text.split(/(?<= )/)) {
    if (signal.aborted) throw new Error("Run cancelled.");
    onText(word);
    await new Promise((r) => setTimeout(r, 5));
  }
  return { text, meta: { model: config.model, mock: true, outputTokens: text.split(" ").length } };
}

const MODEL_LIST_TTL_MS = 60 * 60 * 1000;
let modelCache: { list: ModelList; at: number } | undefined;

/**
 * Models this account can use, from the Models API, cached for an hour. Falls back to the built-in
 * list when there are no credentials, in mock mode, or when the API can't be reached.
 */
export async function listModels(): Promise<ModelList> {
  if (MOCK_CLAUDE) return { models: BUILTIN_MODELS, source: "builtin" };
  if (modelCache && Date.now() - modelCache.at < MODEL_LIST_TTL_MS) return modelCache.list;
  try {
    const models = [];
    for await (const model of getClient().models.list()) {
      if (model.lifecycle === "active") models.push({ id: model.id, label: model.display_name });
    }
    if (models.length === 0) return { models: BUILTIN_MODELS, source: "builtin" };
    modelCache = { list: { models, source: "api" }, at: Date.now() };
    return modelCache.list;
  } catch {
    return { models: BUILTIN_MODELS, source: "builtin" };
  }
}

/** One entry per model that declined and handed the request to a fallback model. */
export function fallbacksIn(content: Anthropic.Beta.BetaContentBlock[]): { from: string; to: string }[] {
  return content
    .filter((block) => block.type === "fallback")
    .map((block) => ({ from: block.from.model, to: block.to.model }));
}

/** Turns SDK errors into short messages for the UI. */
export function describeClaudeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return `Claude authentication failed. ${CREDENTIALS_HINT}`;
  }
  if (err instanceof Anthropic.PermissionDeniedError) return `Claude permission denied: ${err.message}`;
  if (err instanceof Anthropic.NotFoundError) return `Claude model or resource not found: ${err.message}`;
  if (err instanceof Anthropic.RateLimitError) return "Claude rate limit reached. Try again shortly.";
  if (err instanceof Anthropic.BadRequestError) return `Claude rejected the request: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Claude API error ${err.status ?? ""}: ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}
