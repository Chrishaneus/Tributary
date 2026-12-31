/** A model's list prices, in US dollars per million tokens. */
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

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
