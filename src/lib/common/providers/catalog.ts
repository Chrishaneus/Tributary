import type { ProviderFeatures, ProviderKind } from "#lib/common/providers/types.ts";

export const BUILTIN_PROVIDERS = ["anthropic", "claude-code"] as const;

/** Whether an id is one of the providers that are always there. */
export const isBuiltinProvider = (id: string) => (BUILTIN_PROVIDERS as readonly string[]).includes(id);

export const PROVIDER_KINDS: {
  kind: ProviderKind;
  name: string;
  builtin?: boolean;
}[] = [
  { kind: "anthropic", name: "Claude API", builtin: true },
  { kind: "claude-code", name: "Claude Code login", builtin: true },
  { kind: "bedrock", name: "Claude on Amazon Bedrock" },
  { kind: "vertex", name: "Claude on Google Vertex AI" },
  { kind: "foundry", name: "Claude on Microsoft Foundry" },
  { kind: "openai", name: "OpenAI-compatible API" },
  { kind: "gemini", name: "Google Gemini" },
];

export const kindName = (kind: ProviderKind) => PROVIDER_KINDS.find((entry) => entry.kind === kind)?.name ?? kind;

/** Whether a kind runs Claude through the Messages API, so the node's Claude settings apply. */
export const isClaudeKind = (kind: ProviderKind) => kind !== "openai" && kind !== "gemini";

/**
 * What each kind offers beyond text, JSON and tools. Web tools on the clouds follow Anthropic's platform
 * table (December 2026): none on Bedrock, search only on Vertex AI, both on Foundry.
 */
export function featuresOf(kind: ProviderKind): ProviderFeatures {
  switch (kind) {
    case "anthropic":
    case "claude-code":
    case "foundry":
      return { webSearch: true, webFetch: true, effort: true, thinking: true, embeddings: false };
    case "vertex":
      return { webSearch: true, webFetch: false, effort: true, thinking: true, embeddings: false };
    case "bedrock":
      return { webSearch: false, webFetch: false, effort: true, thinking: true, embeddings: false };
    case "openai":
    case "gemini":
      return { webSearch: false, webFetch: false, effort: false, thinking: false, embeddings: true };
  }
}

/** The refusal fallback the clouds use when none is chosen, and the value that turns it off. */
export const DEFAULT_REFUSAL_FALLBACK = "claude-opus-4-8";
export const REFUSAL_FALLBACK_OFF = "off";
