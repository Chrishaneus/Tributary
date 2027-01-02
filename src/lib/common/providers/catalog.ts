import { BUILTIN_PROVIDERS, PROVIDER_KINDS } from "#lib/common/constants";
import { isOpenAIItself } from "#lib/common/providers/chat-models.ts";
import type {
  ProviderConfig,
  ProviderFeatures,
  ProviderKind,
} from "#lib/common/providers/types.ts";

/** Whether an id is one of the providers that are always there. */
export const isBuiltinProvider = (id: string) => (BUILTIN_PROVIDERS as readonly string[]).includes(id);

export const kindName = (kind: ProviderKind) => PROVIDER_KINDS.find((entry) => entry.kind === kind)?.name ?? kind;

/** Whether a kind runs Claude through the Messages API, so the node's Claude settings apply. */
export const isClaudeKind = (kind: ProviderKind) => kind !== "openai" && kind !== "gemini";

/**
 * What each kind offers beyond text, JSON and tools. Web tools on the clouds follow Anthropic's platform
 * table (December 2026): none on Bedrock, search only on Vertex AI, both on Foundry. Effort and thinking
 * work on OpenAI's own API; other servers that offer the same API differ in whether and how they take them.
 */
export function featuresOf(provider: Pick<ProviderConfig, "kind" | "baseUrl">): ProviderFeatures {
  switch (provider.kind) {
    case "anthropic":
    case "claude-code":
    case "foundry":
      return { webSearch: true, webFetch: true, effort: true, thinking: true, embeddings: false };
    case "vertex":
      return { webSearch: true, webFetch: false, effort: true, thinking: true, embeddings: false };
    case "bedrock":
      return { webSearch: false, webFetch: false, effort: true, thinking: true, embeddings: false };
    case "openai": {
      const reasons = isOpenAIItself(provider);
      return { webSearch: false, webFetch: false, effort: reasons, thinking: reasons, embeddings: true };
    }
    case "gemini":
      return { webSearch: false, webFetch: false, effort: true, thinking: true, embeddings: true };
  }
}
