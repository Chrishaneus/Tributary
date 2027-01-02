import type {
  Price,
  Usage,
  RunTotals,
} from "#lib/common/types";
import { PRICES, CACHE_WRITE_MULTIPLIER } from "#lib/common/constants";

/** Whether the cost estimate knows a model's price. */
export const hasPrice = (model: string) => model in PRICES;

/** What tokens cost in dollars at a price, whatever their request's size. */
const costAt = (
  price: Omit<Price, "long">,
  usage: Omit<Usage, "model">,
) =>
  (usage.inputTokens * price.input +
    usage.cacheWriteTokens * price.input * CACHE_WRITE_MULTIPLIER +
    usage.cacheReadTokens * price.cacheRead +
    usage.outputTokens * price.output) /
  1_000_000;

/** What one request cost in dollars, at the price for its size. */
export function requestCost(
  price: Price,
  usage: Omit<Usage, "model">,
): number {
  const prompt = usage.inputTokens + usage.cacheReadTokens + usage.cacheWriteTokens;
  return costAt(price.long && prompt > price.long.over ? price.long : price, usage);
}

/**
 * The estimates of several calls added up, as a field for run details; nothing unless every call has one,
 * so a total never leaves a call out.
 */
export function totalEstimate(metas: (Record<string, unknown> | undefined)[]): { estimatedCostUsd?: number } {
  const costs = metas.map((meta) => meta?.estimatedCostUsd);
  return costs.length && costs.every((cost) => typeof cost === "number")
    ? { estimatedCostUsd: costs.reduce((total, cost) => total + cost, 0) }
    : {};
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

  return costAt(price, usage);
}

/**
 * Adds up the usage of every real model call in a run (mocked calls are skipped). An estimate made when the
 * call ran is used as it is: only then were the provider and the size of each request known.
 */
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

    const cost = typeof meta.estimatedCostUsd === "number" ? meta.estimatedCostUsd : estimateCost(usage);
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
