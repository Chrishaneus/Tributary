import type { ClaudeResult, TokenUsage } from "#lib/server/claude/types.ts";
import Anthropic from "@anthropic-ai/sdk";
import type { BetaMessageStream } from "@anthropic-ai/sdk/lib/BetaMessageStream";
import { MOCK_CLAUDE } from "$app/env/private";
import { checkJsonSchema } from "#lib/common/json.ts";
import { CREDENTIALS_HINT, fallbacksIn, refusalCategory } from "#lib/server/claude/errors.ts";
import { allowOnly, runClaudeCode } from "#lib/server/claude/claude-code.ts";
import { runMock } from "#lib/server/claude/mock.ts";
import { networkPolicy } from "#lib/server/security";
import { baseRequest } from "#lib/server/claude/request.ts";
import { anthropicModelId, claudeClient, platformModelId, webToolsFor } from "#lib/server/providers/claude-clients.ts";
import { runChatModel } from "#lib/server/providers/chat.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import { addUsage, noUsage, usageMeta } from "#lib/server/claude/usage.ts";
import type { ProviderConfig } from "#lib/common/providers";
import type { ClaudeConfig } from "#lib/common/types";

export { getClient } from "#lib/server/claude/client-instance.ts";

/** How many times a paused server-tool turn is resumed before giving up. */
const MAX_RESUMES = 5;

/** One Claude step: the node's settings with its prompts filled in, and where its text goes. */
interface ClaudeStep {
  config: ClaudeConfig;
  prompt: string;
  system: string;
  /** For JSON output. */
  schema: Record<string, unknown> | undefined;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
  signal: AbortSignal;
}

const providerMeta = (provider: ProviderConfig) => ({ provider: provider.id, providerKind: provider.kind });

/**
 * Runs one Claude step on the node's provider. Streams text through `onText` and returns the final text.
 * Adaptive thinking is on; how much the model thinks is set by `effort`. Other model makers' providers
 * don't get Claude's web tools.
 */
export async function runClaude({
  config,
  prompt,
  system,
  onText,
  signal,
  onThinking = () => {},
}: {
  config: ClaudeConfig;
  prompt: string;
  system: string;
  onText: (delta: string) => void;
  signal: AbortSignal;
  onThinking?: (delta: string) => void;
}): Promise<ClaudeResult> {
  const schema = config.outputFormat === "json" ? parseSchemaOrThrow(config.jsonSchema) : undefined;
  const provider = await resolveProvider(config.provider);
  const step: ClaudeStep = { config, prompt, system, schema, onText, onThinking, signal };

  if (MOCK_CLAUDE) {
    const result = await runMock({
      config,
      prompt,
      schema,
      onText,
      onThinking,
      signal,
    });
    return provider.kind === "anthropic" ? result : { ...result, meta: { ...result.meta, ...providerMeta(provider) } };
  }

  if (provider.kind === "claude-code") {
    return runWithClaudeLogin(step);
  }

  if (provider.kind === "openai" || provider.kind === "gemini") {
    return runWithChatModel(step, provider);
  }

  return runWithClaudeApi(step, provider);
}

/** Throws when a reply that should be JSON isn't. A reply cut off at max tokens can't be, so it's let through. */
function checkJson(
  text: string,
  wasCutOff: boolean,
  whose: string,
) {
  if (wasCutOff) {
    return;
  }

  try {
    JSON.parse(text);
  } catch {
    throw new Error(`${whose} reply was not valid JSON.`);
  }
}

/** The step on another model maker's provider. */
async function runWithChatModel(
  step: ClaudeStep,
  provider: ProviderConfig,
): Promise<ClaudeResult> {
  const { config, prompt, system, schema, onText, onThinking, signal } = step;
  const reply = await runChatModel({
    provider,
    request: {
      model: config.model,
      system,
      maxTokens: config.maxTokens,
      schema,
      messages: [{ role: "user", text: prompt }],
      effort: config.effort,
      showThinking: config.showThinking,
    },
    onText,
    onThinking,
    signal,
  });

  const truncated = reply.stop === "max_tokens";
  if (schema) {
    checkJson(reply.text, truncated, "The model's");
  }

  return {
    text: reply.text,
    meta: {
      model: reply.model,
      ...providerMeta(provider),
      stopReason: reply.stop,
      truncated,
      ...usageMeta(reply.usage),
      ...(reply.cost === undefined ? {} : { estimatedCostUsd: reply.cost }),
    },
  };
}

/** The step through Anthropic's Messages API, on Anthropic's own servers or a cloud. */
async function runWithClaudeApi(
  step: ClaudeStep,
  provider: ProviderConfig,
): Promise<ClaudeResult> {
  const { message, blocks, usage, webSearches, webFetches } = await askClaude(step, provider);
  if (message.stop_reason === "pause_turn") {
    throw new Error(`Claude was still using web tools after ${MAX_RESUMES} resumes. Try a narrower prompt.`);
  }

  if (message.stop_reason === "refusal") {
    throw new Error(`Claude declined this request (category: ${refusalCategory(message)}).`);
  }

  // With web tools, text arrives in several blocks around the tool calls; the answer is all of it.
  const text = blocks
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  const truncated = message.stop_reason === "max_tokens";
  if (step.schema) {
    checkJson(text, truncated, "Claude's");
  }

  const fallbacks = fallbacksIn(blocks);

  return {
    text,
    meta: {
      model: anthropicModelId(message.model),
      ...(provider.kind === "anthropic" ? {} : providerMeta(provider)),
      ...(fallbacks.length ? { fallbacks } : {}),
      stopReason: message.stop_reason,
      truncated,
      ...usageMeta(usage),
      ...(webSearches ? { webSearches } : {}),
      ...(webFetches ? { webFetches } : {}),
    },
  };
}

/** What Claude answered: the last message, and the content and usage of every turn it took. */
interface ClaudeAnswer {
  message: Anthropic.Beta.BetaMessage;
  blocks: Anthropic.Beta.BetaContentBlock[];
  usage: TokenUsage;
  webSearches: number;
  webFetches: number;
}

/** Sends the prompt. A server-tool turn can pause; it's resent unchanged so the server resumes, a few times at most. */
async function askClaude(
  step: ClaudeStep,
  provider: ProviderConfig,
): Promise<ClaudeAnswer> {
  const { config, prompt, system, schema, signal } = step;
  const client = await claudeClient({
    provider,
    model: config.model,
    signal,
    policy: networkPolicy,
  });
  const tools = webToolsFor(provider.kind, config.webSearch, config.webFetch);

  const messages: Anthropic.Beta.BetaMessageParam[] = [{ role: "user", content: prompt }];
  const blocks: Anthropic.Beta.BetaContentBlock[] = [];
  const usage = noUsage();
  let webSearches = 0;
  let webFetches = 0;
  let container: string | undefined;

  for (let resumes = 0; ; resumes++) {
    const stream = client.beta.messages.stream(
      {
        ...baseRequest(
          {
            ...config,
            system,
          },
          provider.kind === "anthropic",
        ),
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

    const message = await finalMessage(stream, step);

    blocks.push(...message.content);
    addUsage(usage, message.usage);
    webSearches += message.usage.server_tool_use?.web_search_requests ?? 0;
    webFetches += message.usage.server_tool_use?.web_fetch_requests ?? 0;
    container = message.container?.id ?? container;

    if (message.stop_reason !== "pause_turn" || resumes >= MAX_RESUMES) {
      return { message, blocks, usage, webSearches, webFetches };
    }

    messages.push({
      role: "assistant",
      content: message.content as Anthropic.Beta.BetaContentBlockParam[],
    });
  }
}

/** Passes a reply's text (and thinking) on as it arrives, and returns the whole message. */
async function finalMessage(
  stream: BetaMessageStream,
  step: ClaudeStep,
): Promise<Anthropic.Beta.BetaMessage> {
  const { config, onText, onThinking, signal } = step;

  stream.on("text", onText);
  if (config.showThinking) {
    stream.on("thinking", (delta) => onThinking(delta));
  }

  try {
    return await stream.finalMessage();
  } catch (error) {
    // The SDK raises a plain Error (not an APIError) when it finds no credentials at all.
    if (!(error instanceof Anthropic.APIError) && !signal.aborted) {
      throw new Error(`${(error as Error).message}\n\n${CREDENTIALS_HINT}`, { cause: error });
    }

    throw error;
  }
}

/** The same step through Claude Code and its login, with Claude Code's own web tools. */
async function runWithClaudeLogin(step: ClaudeStep): Promise<ClaudeResult> {
  const { config, prompt, system, schema, onText, onThinking, signal } = step;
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
    ...(web.length ? { canUseTool: allowOnly(web, networkPolicy()) } : {}),
    signal,
    onText,
    onThinking,
  });

  return { text, meta };
}

function parseSchemaOrThrow(text: string): Record<string, unknown> {
  const { schema, problems } = checkJsonSchema(text);
  if (!schema || problems.length) {
    throw new Error(problems[0] ?? "The JSON schema is not valid.");
  }

  return schema;
}
