import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_API_KEY, MOCK_CLAUDE } from "$app/env/private";
import { checkJsonSchema } from "#lib/shared/json.ts";
import { BUILTIN_MODELS, type ModelList } from "#lib/shared/models.ts";
import type { ClaudeConfig } from "#lib/shared/types.ts";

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

/** How many times a paused server-tool turn is resumed before giving up. */
const MAX_RESUMES = 5;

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
  // Anthropic-hosted tools: they run on Anthropic's servers, so this server never fetches for Claude.
  const tools: Anthropic.Beta.BetaToolUnion[] = [
    ...(config.webSearch ? [{ type: "web_search_20260318" as const, name: "web_search" as const, max_uses: 5 }] : []),
    ...(config.webFetch ? [{ type: "web_fetch_20260318" as const, name: "web_fetch" as const, max_uses: 5 }] : []),
  ];

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const blocks: Anthropic.Beta.BetaContentBlock[] = [];
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, webSearches: 0, webFetches: 0 };
  let container: string | undefined;
  let message: Anthropic.Beta.BetaMessage | undefined;

  // A server-tool turn can pause; resend it unchanged so the server resumes. Capped at a few resumes.
  for (let turn = 0; turn <= MAX_RESUMES; turn++) {
    const stream = getClient().beta.messages.stream(
      {
        model: config.model,
        max_tokens: config.maxTokens,
        // The system prompt is the part that repeats across runs, so it's marked for caching. Prompts
        // shorter than the model's minimum cacheable length are simply not cached.
        ...(system.trim()
          ? { system: [{ type: "text" as const, text: system, cache_control: { type: "ephemeral" as const } }] }
          : {}),
        messages,
        ...(tools.length ? { tools } : {}),
        // Web tools filter results in a container; a resumed turn must reuse it.
        ...(container ? { container } : {}),
        // Thinking text is omitted by default; "summarized" returns a readable summary to stream.
        thinking: { type: "adaptive", ...(config.showThinking ? { display: "summarized" as const } : {}) },
        output_config: {
          effort: config.effort,
          ...(schema ? { format: { type: "json_schema" as const, schema } } : {}),
        },
        ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const } : {}),
      },
      { signal },
    );

    stream.on("text", onText);
    if (config.showThinking) stream.on("thinking", (delta) => onThinking(delta));
    try {
      message = await stream.finalMessage();
    } catch (err) {
      // The SDK raises a plain Error (not an APIError) when it finds no credentials at all.
      if (!(err instanceof Anthropic.APIError) && !signal.aborted) {
        throw new Error(`${(err as Error).message}\n\n${CREDENTIALS_HINT}`, { cause: err });
      }
      throw err;
    }

    blocks.push(...message.content);
    usage.input += message.usage.input_tokens;
    usage.output += message.usage.output_tokens;
    usage.cacheRead += message.usage.cache_read_input_tokens ?? 0;
    usage.cacheWrite += message.usage.cache_creation_input_tokens ?? 0;
    usage.webSearches += message.usage.server_tool_use?.web_search_requests ?? 0;
    usage.webFetches += message.usage.server_tool_use?.web_fetch_requests ?? 0;
    container = message.container?.id ?? container;

    if (message.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content: message.content as Anthropic.Beta.BetaContentBlockParam[] });
  }

  if (!message) throw new Error("Claude returned no response.");
  if (message.stop_reason === "pause_turn") {
    throw new Error(`Claude was still using web tools after ${MAX_RESUMES} resumes. Try a narrower prompt.`);
  }
  if (message.stop_reason === "refusal") {
    const category = message.stop_details?.category ?? "unspecified";
    throw new Error(`Claude declined this request (category: ${category}).`);
  }

  // With web tools, text arrives in several blocks around the tool calls; the answer is all of it.
  const text = blocks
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

  const fallbacks = fallbacksIn(blocks);

  return {
    text,
    meta: {
      model: message.model,
      ...(fallbacks.length ? { fallbacks } : {}),
      stopReason: message.stop_reason,
      truncated: message.stop_reason === "max_tokens",
      inputTokens: usage.input,
      outputTokens: usage.output,
      cacheReadTokens: usage.cacheRead,
      cacheWriteTokens: usage.cacheWrite,
      ...(usage.webSearches ? { webSearches: usage.webSearches } : {}),
      ...(usage.webFetches ? { webFetches: usage.webFetches } : {}),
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
