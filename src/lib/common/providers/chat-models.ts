import { GEMINI_MODELS, OPENAI_MODELS } from "#lib/common/constants";
import type { ProviderConfig } from "#lib/common/providers/types.ts";
import type { ChatModelFacts } from "#lib/common/types";

/** The parts of a provider that say whose models it serves. */
type ProviderAddress = Pick<ProviderConfig, "kind" | "baseUrl">;

/** Whether a provider is OpenAI's own API, and not another server that offers the same one. */
export const isOpenAIItself = ({
  kind,
  baseUrl,
}: ProviderAddress) => kind === "openai" && /^https:\/\/api\.openai\.com(\/|$)/.test((baseUrl ?? "").trim());

/** What ends the name of a fixed version: a date on OpenAI's models, three digits on Gemini's. */
const VERSION = /-(\d{4}-\d{2}-\d{2}|\d{3})$/;

/**
 * What's known about one of OpenAI's or Gemini's models, or nothing for a model that isn't in the lists.
 * Other servers' models are never known, even under the same name: they have their own limits and prices.
 */
export function chatModelFacts(
  provider: ProviderAddress,
  model: string,
): ChatModelFacts | undefined {
  const id = model.trim().replace(/^models\//, "");
  if (isOpenAIItself(provider)) {
    return OPENAI_MODELS[id] ?? OPENAI_MODELS[id.replace(VERSION, "")];
  }

  if (provider.kind === "gemini") {
    return GEMINI_MODELS[id] ?? GEMINI_MODELS[id.replace(VERSION, "")];
  }

  return undefined;
}
