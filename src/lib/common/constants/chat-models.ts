import type { ChatModelFacts } from "#lib/common/types";

/**
 * What OpenAI's own API says about its models, from https://developers.openai.com/api/docs/models and the
 * pricing page (January 2027). Its model list names models only, so what each takes is kept here. Prices are
 * the standard tier's, in US dollars per million tokens. Models that don't reason have no efforts.
 */
export const OPENAI_MODELS: Record<string, ChatModelFacts> = {
  "gpt-6.3-astra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 8, output: 40, cacheRead: 0.4, long: { over: 272_000, input: 16, output: 60, cacheRead: 0.8 } },
  },
  "gpt-6.2-astra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 8, output: 40, cacheRead: 0.4, long: { over: 272_000, input: 16, output: 60, cacheRead: 0.8 } },
  },
  "gpt-6.2-sol": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 2, output: 10, cacheRead: 0.1, long: { over: 272_000, input: 4, output: 15, cacheRead: 0.2 } },
  },
  "gpt-6.1-sol": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 2, output: 10, cacheRead: 0.1, long: { over: 272_000, input: 4, output: 15, cacheRead: 0.2 } },
  },
  "gpt-6.1-terra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 1, output: 5, cacheRead: 0.05, long: { over: 272_000, input: 2, output: 7.5, cacheRead: 0.1 } },
  },
  "gpt-6-astra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 10, output: 50, cacheRead: 1, long: { over: 272_000, input: 20, output: 75, cacheRead: 2 } },
  },
  "gpt-6-sol": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 2, output: 10, cacheRead: 0.2, long: { over: 272_000, input: 4, output: 15, cacheRead: 0.4 } },
  },
  "gpt-6-luna": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: {
      input: 0.1,
      output: 0.5,
      cacheRead: 0.01,
      long: { over: 272_000, input: 0.2, output: 0.75, cacheRead: 0.02 },
    },
  },
  "gpt-5.6-sol": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 5, output: 30, cacheRead: 0.5, long: { over: 272_000, input: 10, output: 45, cacheRead: 1 } },
  },
  "gpt-5.6-terra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: { input: 2, output: 12, cacheRead: 0.2, long: { over: 272_000, input: 4, output: 18, cacheRead: 0.4 } },
  },
  "gpt-5.6-luna": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
    price: {
      input: 0.2,
      output: 1.2,
      cacheRead: 0.02,
      long: { over: 272_000, input: 0.4, output: 1.8, cacheRead: 0.04 },
    },
  },
  "gpt-5.5": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: { input: 5, output: 30, cacheRead: 0.5, long: { over: 272_000, input: 10, output: 45, cacheRead: 1 } },
  },
  // The pro models have no cheaper price for cached input.
  "gpt-5.5-pro": {
    efforts: ["medium", "high", "xhigh"],
    price: { input: 30, output: 180, cacheRead: 30, long: { over: 272_000, input: 60, output: 270, cacheRead: 60 } },
  },
  "gpt-5.4": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: {
      input: 2.5,
      output: 15,
      cacheRead: 0.25,
      long: { over: 272_000, input: 5, output: 22.5, cacheRead: 0.5 },
    },
  },
  "gpt-5.4-pro": {
    efforts: ["medium", "high", "xhigh"],
    price: { input: 30, output: 180, cacheRead: 30, long: { over: 272_000, input: 60, output: 270, cacheRead: 60 } },
  },
  "gpt-5.4-mini": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: { input: 0.75, output: 4.5, cacheRead: 0.075 },
  },
  "gpt-5.4-nano": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: { input: 0.2, output: 1.25, cacheRead: 0.02 },
  },
  "gpt-5.3-codex": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: { input: 1.75, output: 14, cacheRead: 0.175 },
  },
  "gpt-5.2": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: { input: 1.75, output: 14, cacheRead: 0.175 },
  },
  "gpt-5.2-pro": {
    efforts: ["medium", "high", "xhigh"],
    price: { input: 21, output: 168, cacheRead: 21 },
  },
  "gpt-5.1": {
    efforts: ["low", "medium", "high"],
    price: { input: 1.25, output: 10, cacheRead: 0.125 },
  },
  "gpt-5": {
    efforts: ["low", "medium", "high"],
    price: { input: 1.25, output: 10, cacheRead: 0.125 },
  },
  "gpt-5-mini": {
    efforts: ["low", "medium", "high"],
    price: { input: 0.25, output: 2, cacheRead: 0.025 },
  },
  "gpt-5-nano": {
    efforts: ["low", "medium", "high"],
    price: { input: 0.05, output: 0.4, cacheRead: 0.005 },
  },
  "gpt-5-pro": { efforts: ["high"], price: { input: 15, output: 120, cacheRead: 15 } },
  o3: { efforts: ["low", "medium", "high"], price: { input: 2, output: 8, cacheRead: 0.5 } },
  "gpt-4.1": { efforts: [], price: { input: 2, output: 8, cacheRead: 0.5 } },
  "gpt-4.1-mini": { efforts: [], price: { input: 0.4, output: 1.6, cacheRead: 0.1 } },
  "gpt-4o": { efforts: [], price: { input: 2.5, output: 10, cacheRead: 1.25 } },
  "gpt-4o-mini": { efforts: [], price: { input: 0.15, output: 0.6, cacheRead: 0.075 } },
};

/**
 * The same for Gemini, from https://aistudio.google.com/docs/thinking and its pricing page (January 2027,
 * the paid tier's prices for text). Its model list says whether a model thinks, but not which levels it takes.
 * Gemini 2.5 models think without taking a level.
 */
export const GEMINI_MODELS: Record<string, ChatModelFacts> = {
  "gemini-4-carbon": { efforts: ["low", "medium", "high"], price: { input: 4, output: 20, cacheRead: 0.2 } },
  "gemini-4-neon": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: { input: 3, output: 15, cacheRead: 0.15 },
  },
  "gemini-helium": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: { input: 1.5, output: 7.5, cacheRead: 0.075 },
  },
  "gemini-4-hydrogen": {
    efforts: ["low", "medium", "high", "xhigh"],
    price: { input: 1.5, output: 7.5, cacheRead: 0.075 },
  },
  "gemini-3.8-flash": { efforts: ["low", "medium", "high"], price: { input: 1.5, output: 7.5, cacheRead: 0.15 } },
  "gemini-3.6-flash": { efforts: ["low", "medium", "high"], price: { input: 1.5, output: 7.5, cacheRead: 0.15 } },
  "gemini-3.5-flash-lite": { efforts: ["low", "medium", "high"], price: { input: 0.3, output: 2.5, cacheRead: 0.03 } },
  "gemini-3.1-pro-preview": {
    efforts: ["low", "medium", "high"],
    price: { input: 2, output: 12, cacheRead: 0.2, long: { over: 200_000, input: 4, output: 18, cacheRead: 0.4 } },
  },
  "gemini-3.1-flash-lite": {
    efforts: ["low", "medium", "high"],
    price: { input: 0.25, output: 1.5, cacheRead: 0.025 },
  },
  "gemini-3-flash-preview": { efforts: ["low", "medium", "high"], price: { input: 0.5, output: 3, cacheRead: 0.05 } },
  "gemini-3-pro-preview": { efforts: ["low", "high"] },
  "gemini-2.5-flash-lite": { efforts: [], price: { input: 0.1, output: 0.4, cacheRead: 0.01 } },
};

/** What ends the name of a fixed version: a date on OpenAI's models, three digits on Gemini's. */
export const MODEL_VERSION = /-(\d{4}-\d{2}-\d{2}|\d{3})$/;
