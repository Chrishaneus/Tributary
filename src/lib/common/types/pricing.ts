/** A model's list prices, in US dollars per million tokens. */
export interface Price {
  input: number;
  output: number;
  cacheRead: number;
  /** What every token of a request costs when its input, cached or not, is over this many tokens. */
  long?: {
    over: number;
    input: number;
    output: number;
    cacheRead: number;
  };
}

export interface Usage {
  model: string;
  /**
   * The provider's kind, when the call didn't go to the Claude API. Foundry bills Anthropic's list prices;
   * Bedrock and Vertex AI bill their own. Calls to OpenAI and Gemini carry their own estimate.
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
