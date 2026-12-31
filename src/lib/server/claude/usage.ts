import type Anthropic from "@anthropic-ai/sdk";

/** Tokens a step used, added up over all its requests. */
export interface TokenUsage {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
}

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

/** The total, as run details show it. */
export const usageMeta = (total: TokenUsage) => ({
  inputTokens: total.input,
  outputTokens: total.output,
  cacheReadTokens: total.cacheRead,
  cacheWriteTokens: total.cacheWrite,
});
