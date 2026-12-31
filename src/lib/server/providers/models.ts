import { listModels } from "#lib/server/claude/models.ts";
import { MOCK_CLAUDE } from "$app/env/private";
import { BUILTIN_MODELS } from "#lib/common/constants/models.ts";
import type { ModelList, ModelOption } from "#lib/common/types.ts";
import { featuresOf } from "#lib/common/providers/catalog.ts";
import type { ProviderConfig } from "#lib/common/providers/types.ts";

const LIST_MAX_AGE_MS = 60 * 60 * 1000;
const cache = new Map<
  string,
  {
    list: ModelList;
    at: number;
  }
>();

/** Forgets the cached lists (after the providers change, and for tests). */
export function forgetModelLists() {
  cache.clear();
}

const extra = (
  provider: ProviderConfig,
  known: ModelOption[],
): ModelOption[] =>
  [provider.defaultModel, ...(provider.extraModels ?? [])]
    .filter((id): id is string => Boolean(id) && !known.some((model) => model.id === id))
    .filter((id, i, all) => all.indexOf(id) === i)
    .map((id) => ({ id, label: id }));

/**
 * The models a provider offers. The Claude API's come from the Models API; the clouds have no such list,
 * so they offer the built-in Claude models (with the web tools the cloud has) plus any added in Settings.
 * OpenAI-compatible servers and Gemini list their own. A list that can't be fetched falls back to the
 * provider's default and added models.
 */
export async function listModelsFor(
  provider: ProviderConfig,
  signal = AbortSignal.timeout(15_000),
): Promise<ModelList> {
  switch (provider.kind) {
    case "anthropic":
      return listModels();
    case "claude-code":
      return { models: BUILTIN_MODELS, source: "builtin" };
    case "bedrock":
    case "vertex":
    case "foundry": {
      const { webSearch, webFetch } = featuresOf(provider.kind);
      const models = BUILTIN_MODELS.map((model) => ({
        ...model,
        ...(model.webTools ? { webTools: webSearch || webFetch } : {}),
      }));

      return { models: [...models, ...extra(provider, models)], source: "builtin" };
    }
    case "openai":
    case "gemini": {
      const own = extra(provider, []);
      if (MOCK_CLAUDE) {
        return { models: own, source: "builtin" };
      }

      const key = JSON.stringify(provider);
      const cached = cache.get(key);
      if (cached && Date.now() - cached.at < LIST_MAX_AGE_MS) {
        return cached.list;
      }

      try {
        const models =
          provider.kind === "openai" ? await openAIOptions(provider, signal) : await geminiOptions(provider, signal);
        const list: ModelList = { models: [...models, ...extra(provider, models)], source: "api" };

        cache.set(key, {
          list,
          at: Date.now(),
        });
        return list;
      } catch {
        return { models: own, source: "builtin" };
      }
    }
  }
}

async function openAIOptions(
  provider: ProviderConfig,
  signal: AbortSignal,
): Promise<ModelOption[]> {
  const { isChatModelId, listOpenAIModels } = await import("#lib/server/providers/openai.ts");
  return (await listOpenAIModels(provider, signal))
    .filter(isChatModelId)
    .sort()
    .map((id) => ({ id, label: id }));
}

async function geminiOptions(
  provider: ProviderConfig,
  signal: AbortSignal,
): Promise<ModelOption[]> {
  const { listGeminiModels } = await import("#lib/server/providers/gemini.ts");
  return (await listGeminiModels(provider, signal))
    .filter((model) => model.supportedGenerationMethods?.includes("generateContent"))
    .map((model) => ({
      id: model.name.replace(/^models\//, ""),
      label: model.displayName ?? model.name,
      ...(model.outputTokenLimit ? { maxTokens: model.outputTokenLimit } : {}),
    }));
}

/** The embedding models a provider offers, for the Embeddings node. */
export async function listEmbeddingModels(
  provider: ProviderConfig,
  signal = AbortSignal.timeout(15_000),
): Promise<string[]> {
  if (MOCK_CLAUDE) {
    return [];
  }

  try {
    if (provider.kind === "openai") {
      const { listOpenAIModels } = await import("#lib/server/providers/openai.ts");
      return (await listOpenAIModels(provider, signal)).filter((id) => /embed/i.test(id)).sort();
    }

    if (provider.kind === "gemini") {
      const { listGeminiModels } = await import("#lib/server/providers/gemini.ts");
      return (await listGeminiModels(provider, signal))
        .filter((method) => method.supportedGenerationMethods?.some((method) => /embed/i.test(method)))
        .map((model) => model.name.replace(/^models\//, ""));
    }
  } catch {
    // Not listed; the node's field takes any model id.
  }

  return [];
}
