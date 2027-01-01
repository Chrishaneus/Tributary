import type { ChatModelFacts } from "#lib/common/types";

/**
 * What OpenAI's own API says about its models, from https://developers.openai.com/api/docs/models (January
 * 2027). Its model list names models only, so what each takes is kept here. Models that don't reason have no
 * efforts.
 */
export const OPENAI_MODELS: Record<string, ChatModelFacts> = {
  "gpt-6.3-astra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-6.2-astra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-6.2-sol": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-6.1-sol": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-6.1-terra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-6-astra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-6-sol": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-6-luna": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-5.6-sol": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-5.6-terra": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-5.6-luna": {
    efforts: ["low", "medium", "high", "xhigh", "max"],
  },
  "gpt-5.5": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gpt-5.5-pro": {
    efforts: ["medium", "high", "xhigh"],
  },
  "gpt-5.4": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gpt-5.4-pro": {
    efforts: ["medium", "high", "xhigh"],
  },
  "gpt-5.4-mini": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gpt-5.4-nano": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gpt-5.3-codex": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gpt-5.2": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gpt-5.2-pro": {
    efforts: ["medium", "high", "xhigh"],
  },
  "gpt-5.1": {
    efforts: ["low", "medium", "high"],
  },
  "gpt-5": {
    efforts: ["low", "medium", "high"],
  },
  "gpt-5-mini": {
    efforts: ["low", "medium", "high"],
  },
  "gpt-5-nano": {
    efforts: ["low", "medium", "high"],
  },
  "gpt-5-pro": { efforts: ["high"] },
  o3: { efforts: ["low", "medium", "high"] },
  "gpt-4.1": { efforts: [] },
  "gpt-4.1-mini": { efforts: [] },
  "gpt-4o": { efforts: [] },
  "gpt-4o-mini": { efforts: [] },
};

/**
 * The same for Gemini, from https://aistudio.google.com/docs/thinking (January 2027). Its model list says whether a model thinks, but not which levels it takes.
 * Gemini 2.5 models think without taking a level.
 */
export const GEMINI_MODELS: Record<string, ChatModelFacts> = {
  "gemini-4-carbon": { efforts: ["low", "medium", "high"] },
  "gemini-4-neon": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gemini-helium": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gemini-4-hydrogen": {
    efforts: ["low", "medium", "high", "xhigh"],
  },
  "gemini-3.8-flash": { efforts: ["low", "medium", "high"] },
  "gemini-3.6-flash": { efforts: ["low", "medium", "high"] },
  "gemini-3.5-flash-lite": { efforts: ["low", "medium", "high"] },
  "gemini-3.1-pro-preview": {
    efforts: ["low", "medium", "high"],
  },
  "gemini-3.1-flash-lite": {
    efforts: ["low", "medium", "high"],
  },
  "gemini-3-flash-preview": { efforts: ["low", "medium", "high"] },
  "gemini-3-pro-preview": { efforts: ["low", "high"] },
  "gemini-2.5-flash-lite": { efforts: [] },
};
