import { PRICES, CACHE_WRITE_MULTIPLIER } from "#lib/common/constants/prices.ts";

/** Whether the cost estimate knows a model's price. */
export const hasPrice = (model: string) => model in PRICES;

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
  if (usage.providerKind && !["anthropic", "claude-code", "foundry"].includes(usage.providerKind)) {
    return null;
  }

  const price = PRICES[usage.model];
  if (!price) {
    return null;
  }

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
    if (
      !meta ||
      meta.mock ||
      typeof meta.outputTokens !== "number" ||
      typeof meta.model !== "string"
    ) {
      continue;
    }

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
  if (amount === 0) {
    return "$0";
  }

  if (amount < 0.01) {
    return "under $0.01";
  }

  return `$${amount.toFixed(2)}`;
}
