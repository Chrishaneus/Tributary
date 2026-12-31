import type Anthropic from "@anthropic-ai/sdk";
import type { Effort } from "#lib/common/types.ts";

// Models that accept the server-side refusal fallback (`fallbacks: "default"`).
const FALLBACK_MODELS = new Set([
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-opus-5-6",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-6",
  "claude-sonnet-5-5",
]);

/** Settings shared by every Claude request this app makes. */
export interface RequestSettings {
  model: string;
  maxTokens: number;
  effort: Effort;
  system: string;
  showThinking: boolean;
}

/**
 * The parts of a Messages request that every Claude node sends: the cached system prompt, adaptive
 * thinking, effort, and the refusal fallback for the models that support it.
 */
export function baseRequest(
  settings: RequestSettings,
  serverFallbacks = true,
) {
  return {
    model: settings.model,
    max_tokens: settings.maxTokens,
    // The system prompt is the part that repeats across runs, so it's marked for caching. Prompts
    // shorter than the model's minimum cacheable length are simply not cached.
    ...(settings.system.trim()
      ? { system: [{ type: "text" as const, text: settings.system, cache_control: { type: "ephemeral" as const } }] }
      : {}),
    // Thinking text is omitted by default; "summarized" returns a readable summary to stream.
    thinking: { type: "adaptive" as const, ...(settings.showThinking ? { display: "summarized" as const } : {}) },
    // Only the Claude API has server-side fallbacks; the clouds' clients fall back in the SDK instead.
    ...(serverFallbacks && FALLBACK_MODELS.has(settings.model)
      ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
      : {}),
  } satisfies Partial<Anthropic.Beta.MessageCreateParams>;
}

/** Anthropic-hosted web tools: they run on Anthropic's servers, so this server never fetches for Claude. */
export function webTools(
  webSearch: boolean,
  webFetch: boolean,
): Anthropic.Beta.BetaToolUnion[] {
  return [
    ...(webSearch ? [{ type: "web_search_20260318" as const, name: "web_search" as const, max_uses: 5 }] : []),
    ...(webFetch ? [{ type: "web_fetch_20260318" as const, name: "web_fetch" as const, max_uses: 5 }] : []),
  ];
}
