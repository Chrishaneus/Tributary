import type { TokenUsage } from "#lib/server/claude/types.ts";
import type Anthropic from "@anthropic-ai/sdk";

export const noUsage = (): TokenUsage => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

/** Adds one reply's tokens to the total. */
export function addUsage(
  total: TokenUsage,
  usage: Anthropic.Beta.BetaUsage,
): void {
  total.input += usage.input_tokens;
  total.output += usage.output_tokens;
  total.cacheRead += usage.cache_read_input_tokens ?? 0;
  total.cacheWrite += usage.cache_creation_input_tokens ?? 0;
}

/** Adds another model maker's reply to the total. */
export function addReplyUsage(
  total: TokenUsage,
  usage: TokenUsage,
): void {
  total.input += usage.input;
  total.output += usage.output;
  total.cacheRead += usage.cacheRead;
  total.cacheWrite += usage.cacheWrite;
}

/** The total, as run details show it. */
export const usageMeta = (total: TokenUsage) => ({
  inputTokens: total.input,
  outputTokens: total.output,
  cacheReadTokens: total.cacheRead,
  cacheWriteTokens: total.cacheWrite,
});
