/**
 * Claude API list prices in US dollars per million tokens (first-party API, December 2026).
 * Used only for estimates in the UI: check https://platform.claude.com/docs/en/about-claude/pricing
 * for current prices.
 */
interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

const PRICES: Record<string, Price> = {
  "claude-fable-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-mythos-5-2": { input: 8, output: 40, cacheRead: 0.2 },
  "claude-fable-5-1": { input: 10, output: 50, cacheRead: 1 },
  "claude-mythos-5-1": { input: 10, output: 50, cacheRead: 1 },
  "claude-fable-5": { input: 10, output: 50, cacheRead: 1 },
  "claude-opus-5-6": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5-5": { input: 4, output: 20, cacheRead: 0.2 },
  "claude-opus-5": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-8": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-7": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-opus-4-6": { input: 5, output: 25, cacheRead: 0.5 },
  "claude-sonnet-5-6": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5-5": { input: 2, output: 10, cacheRead: 0.1 },
  "claude-sonnet-5": { input: 2, output: 10, cacheRead: 0.2 },
  "claude-sonnet-4-6": { input: 3, output: 15, cacheRead: 0.3 },
  // Haiku 5.5's price applies to prompts up to 100K tokens; longer prompts cost more.
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheRead: 0.01 },
  "claude-haiku-4-5": { input: 1, output: 5, cacheRead: 0.1 },
};

/** Whether the cost estimate knows a model's price. */
export const hasPrice = (model: string) => model in PRICES;

/** Writing to the 5-minute cache costs 1.25 times the input price. */
const CACHE_WRITE_MULTIPLIER = 1.25;

export interface Usage {
  model: string;
  /**
   * The provider's kind, when the call didn't go to the Claude API. Foundry bills Anthropic's list prices;
   * Bedrock and Vertex AI bill their own, and other model makers' prices aren't known here.
   */
  providerKind?: string;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

/** Estimated cost in dollars, or null when the model's price isn't known. */
export function estimateCost(usage: Usage): number | null {
  if (usage.providerKind && !["anthropic", "claude-code", "foundry"].includes(usage.providerKind)) return null;

  const price = PRICES[usage.model];
  if (!price) return null;

  return (
    (usage.inputTokens * price.input +
      usage.cacheWriteTokens * price.input * CACHE_WRITE_MULTIPLIER +
      usage.cacheReadTokens * price.cacheRead +
      usage.outputTokens * price.output) /
    1_000_000
  );
}

export interface RunTotals {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  /** Estimated dollars for the calls whose model price is known. */
  cost: number;
  /** True when at least one call used a model without a known price. */
  partial: boolean;
}

/** Adds up the usage of every real Claude call in a run (mocked calls are skipped). */
export function totalUsage(metas: (Record<string, unknown> | undefined)[]): RunTotals {
  const totals: RunTotals = { calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cost: 0, partial: false };
  for (const meta of metas) {
    if (!meta || meta.mock || typeof meta.outputTokens !== "number" || typeof meta.model !== "string") continue;

    const usage: Usage = {
      model: meta.model,
      ...(typeof meta.providerKind === "string" ? { providerKind: meta.providerKind } : {}),
      inputTokens: Number(meta.inputTokens ?? 0),
      outputTokens: Number(meta.outputTokens ?? 0),
      cacheReadTokens: Number(meta.cacheReadTokens ?? 0),
      cacheWriteTokens: Number(meta.cacheWriteTokens ?? 0),
    };
    totals.calls += 1;
    totals.inputTokens += usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
    totals.outputTokens += usage.outputTokens;
    totals.cacheReadTokens += usage.cacheReadTokens;

    const cost = estimateCost(usage);
    if (cost === null) {
      totals.partial = true;
    } else {
      totals.cost += cost;
    }
  }

  return totals;
}

export function formatDollars(amount: number): string {
  if (amount === 0) return "$0";
  if (amount < 0.01) return "under $0.01";
  return `$${amount.toFixed(2)}`;
}
