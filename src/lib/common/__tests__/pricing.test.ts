import { describe, expect, it } from "vitest";
import { estimateCost, formatDollars, hasPrice, totalUsage } from "#lib/common/pricing.ts";
import { BUILTIN_MODELS } from "#lib/common/constants/models.ts";

describe("pricing", () => {
  it("prices input, output and cache tokens", () => {
    const cost = estimateCost({
      model: "claude-opus-5-5",
      inputTokens: 1_000_000,
      outputTokens: 1_000_000,
      cacheReadTokens: 1_000_000,
      cacheWriteTokens: 1_000_000,
    });
    expect(cost).toBeCloseTo(4 + 20 + 0.2 + 5);
  });

  it("returns null for unknown models", () => {
    expect(
      estimateCost({
        model: "x",
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
    ).toBeNull();
  });

  it("totals real calls, skips mocked ones and flags unknown models", () => {
    const totals = totalUsage([
      { model: "claude-sonnet-5-5", inputTokens: 1000, outputTokens: 500, cacheReadTokens: 2000, cacheWriteTokens: 0 },
      { model: "mystery", inputTokens: 10, outputTokens: 10 },
      { model: "claude-opus-5-5", outputTokens: 99, mock: true },
      undefined,
      { branch: "true" },
    ]);

    expect(totals).toMatchObject({
      calls: 2,
      inputTokens: 3010,
      outputTokens: 510,
      cacheReadTokens: 2000,
      partial: true,
    });
    expect(totals.cost).toBeCloseTo((1000 * 2 + 2000 * 0.1 + 500 * 10) / 1e6);
  });

  it("formats small amounts", () => {
    expect(formatDollars(0)).toBe("$0");
    expect(formatDollars(0.004)).toBe("under $0.01");
    expect(formatDollars(1.234)).toBe("$1.23");
  });
});

describe("prices", () => {
  it("knows the price of every model in the built-in list", () => {
    expect(BUILTIN_MODELS.filter((model) => !hasPrice(model.id)).map((model) => model.id)).toEqual([]);
  });
});
