import Anthropic from "@anthropic-ai/sdk";
import { MOCK_CLAUDE } from "$app/env/private";
import { checkJsonSchema } from "#lib/common/json.ts";
import { CREDENTIALS_HINT, fallbacksIn } from "#lib/server/claude/errors.ts";
import { allowOnly, runClaudeCode } from "#lib/server/claude/claude-code.ts";
import { runMock } from "#lib/server/claude/mock.ts";
import { netPolicy } from "#lib/server/security/network-policy.ts";
import { baseRequest } from "#lib/server/claude/request.ts";
import { anthropicModelId, claudeClient, platformModelId, webToolsFor } from "#lib/server/providers/claude-clients.ts";
import { runChatModel } from "#lib/server/providers/chat.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import type { ClaudeConfig } from "#lib/common/types.ts";

export { getClient } from "#lib/server/claude/client-instance.ts";

/** How many times a paused server-tool turn is resumed before giving up. */
const MAX_RESUMES = 5;

export interface ClaudeResult {
  text: string;
  meta: Record<string, unknown>;
}

/**
 * Runs one Claude step on the node's provider. Streams text through `onText` and returns the final text.
 * Adaptive thinking is on; how much the model thinks is set by `effort`. Other model makers' providers
 * get the prompt, system prompt, max tokens and JSON schema only.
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
  const provider = await resolveProvider(config.provider);
  const tag = { provider: provider.id, providerKind: provider.kind };
  if (MOCK_CLAUDE) {
    const result = await runMock(config, prompt, schema, onText, onThinking, signal);
    return provider.kind === "anthropic" ? result : { ...result, meta: { ...result.meta, ...tag } };
  }
  if (provider.kind === "claude-code") {
    return runWithClaudeLogin(config, prompt, system, schema, onText, onThinking, signal);
  }
  if (provider.kind === "openai" || provider.kind === "gemini") {
    const reply = await runChatModel(
      provider,
      { model: config.model, system, maxTokens: config.maxTokens, schema, messages: [{ role: "user", text: prompt }] },
      onText,
      signal,
    );
    if (schema && reply.stop !== "max_tokens") {
      try {
        JSON.parse(reply.text);
      } catch {
        throw new Error("The model's reply was not valid JSON.");
      }
    }
    return {
      text: reply.text,
      meta: {
        model: reply.model,
        ...tag,
        stopReason: reply.stop,
        truncated: reply.stop === "max_tokens",
        inputTokens: reply.usage.input,
        outputTokens: reply.usage.output,
      },
    };
  }

  const client = await claudeClient(provider, config.model, signal, netPolicy);
  const tools = webToolsFor(provider.kind, config.webSearch, config.webFetch);

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const blocks: Anthropic.Beta.BetaContentBlock[] = [];
  const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, webSearches: 0, webFetches: 0 };
  let container: string | undefined;
  let message: Anthropic.Beta.BetaMessage | undefined;

  // A server-tool turn can pause; resend it unchanged so the server resumes. Capped at a few resumes.
  for (let turn = 0; turn <= MAX_RESUMES; turn++) {
    const stream = client.beta.messages.stream(
      {
        ...baseRequest({ ...config, system }, provider.kind === "anthropic"),
        model: platformModelId(provider.kind, config.model),
        messages,
        ...(tools.length ? { tools } : {}),
        // Web tools filter results in a container; a resumed turn must reuse it.
        ...(container ? { container } : {}),
        output_config: {
          effort: config.effort,
          ...(schema ? { format: { type: "json_schema" as const, schema } } : {}),
        },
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
      model: anthropicModelId(message.model),
      ...(provider.kind === "anthropic" ? {} : tag),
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

/** The same step through Claude Code and its login, with Claude Code's own web tools. */
async function runWithClaudeLogin(
  config: ClaudeConfig,
  prompt: string,
  system: string,
  schema: Record<string, unknown> | undefined,
  onText: (delta: string) => void,
  onThinking: (delta: string) => void,
  signal: AbortSignal,
): Promise<ClaudeResult> {
  const web = [...(config.webSearch ? ["WebSearch"] : []), ...(config.webFetch ? ["WebFetch"] : [])];
  const { text, meta } = await runClaudeCode({
    prompt,
    system,
    model: config.model,
    effort: config.effort,
    maxTokens: config.maxTokens,
    // One turn to answer, plus turns for web tool calls and for handing over structured output.
    maxTurns: 1 + (web.length ? 10 : 0) + (schema ? 2 : 0),
    showThinking: config.showThinking,
    schema,
    builtinTools: web,
    ...(web.length ? { canUseTool: allowOnly(web, netPolicy()) } : {}),
    signal,
    onText,
    onThinking,
  });
  return { text, meta };
}

function parseSchemaOrThrow(text: string): Record<string, unknown> {
  const { schema, problems } = checkJsonSchema(text);
  if (!schema || problems.length) throw new Error(problems[0] ?? "The JSON schema is not valid.");
  return schema;
}
