// Providers: where Claude, Classify and Agent nodes send their requests. The Claude API and the Claude Code
// login are always there; the others are set up in Settings and kept in providers.json (addresses and the
// names of secrets only: keys stay in .env).

export type ProviderKind = "anthropic" | "claude-code" | "bedrock" | "vertex" | "foundry" | "openai" | "gemini";

/** A provider as providers.json keeps it. Which fields apply depends on the kind. */
export interface ProviderConfig {
  /** What nodes store: lowercase letters, digits and dashes, such as "bedrock-us". */
  id: string;
  kind: ProviderKind;
  /** What lists show; the kind's name when empty. */
  label: string;
  /** bedrock, vertex: the region, such as us-east-1 or global. */
  region?: string;
  /** vertex: the Google Cloud project's id. */
  projectId?: string;
  /** foundry: the Foundry resource's name ({resource}.services.ai.azure.com). */
  resource?: string;
  /**
   * openai: the API's address, such as https://api.openai.com/v1 or http://localhost:11434/v1. foundry:
   * instead of a resource, a deployment hosted on Anthropic's own address.
   */
  baseUrl?: string;
  /**
   * Secret names: an API key (foundry, openai, gemini; bedrock's API key; anthropic's own key, optional),
   * AWS access keys (bedrock, optional: else the usual AWS credentials), or a service account's JSON key
   * (vertex, optional: else Google's application default credentials).
   */
  apiKeySecret?: string;
  awsAccessKeySecret?: string;
  awsSecretKeySecret?: string;
  keySecret?: string;
  /** openai, gemini: the model nodes use when they don't choose one. */
  defaultModel?: string;
  /**
   * bedrock, vertex, foundry: the model a request Claude declines is sent to once more (Anthropic's id,
   * or the cloud's); empty for Claude Opus 4.8, "off" to not fall back.
   */
  refusalFallback?: string;
  /** Model ids to offer besides the built-in or listed ones, such as a Foundry deployment's name. */
  extraModels?: string[];
}

export interface ProvidersFile {
  /** The provider nodes use when they don't choose one; empty for automatic (see CLAUDE_SIGN_IN). */
  default: string;
  providers: ProviderConfig[];
}

/** What the browser gets for each provider: its settings, plus what it can do. */
export interface ProviderSummary extends ProviderConfig {
  builtin: boolean;
  /** Runs Claude through Anthropic's Messages API (so Claude's own settings apply). */
  claude: boolean;
  /** Which of Claude's extra features it offers. */
  features: ProviderFeatures;
}

export interface ProviderFeatures {
  webSearch: boolean;
  webFetch: boolean;
  /** Effort levels and adaptive thinking. */
  effort: boolean;
  /** Summaries of Claude's thinking. */
  thinking: boolean;
  /** Text embeddings, for the Embeddings node. */
  embeddings: boolean;
}

export const BUILTIN_PROVIDERS = ["anthropic", "claude-code"] as const;

/** Whether an id is one of the providers that are always there. */
export const isBuiltinProvider = (id: string) => (BUILTIN_PROVIDERS as readonly string[]).includes(id);

export const PROVIDER_KINDS: { kind: ProviderKind; name: string; builtin?: boolean }[] = [
  { kind: "anthropic", name: "Claude API", builtin: true },
  { kind: "claude-code", name: "Claude Code login", builtin: true },
  { kind: "bedrock", name: "Claude on Amazon Bedrock" },
  { kind: "vertex", name: "Claude on Google Vertex AI" },
  { kind: "foundry", name: "Claude on Microsoft Foundry" },
  { kind: "openai", name: "OpenAI-compatible API" },
  { kind: "gemini", name: "Google Gemini" },
];

export const kindName = (kind: ProviderKind) => PROVIDER_KINDS.find((k) => k.kind === kind)?.name ?? kind;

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

export const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** The refusal fallback the clouds use when none is chosen, and the value that turns it off. */
export const DEFAULT_REFUSAL_FALLBACK = "claude-opus-4-8";
export const REFUSAL_FALLBACK_OFF = "off";
const SECRET_NAME = /^[A-Za-z0-9_]+$/;

/** What's wrong with a provider's settings, if anything; one sentence each. */
export function providerProblems(p: ProviderConfig, others: ProviderConfig[] = []): string[] {
  const problems: string[] = [];
  if (!PROVIDER_ID.test(p.id)) {
    problems.push("The name may only contain lowercase letters, digits and dashes.");
  } else if (isBuiltinProvider(p.id)) {
    problems.push(`"${p.id}" is a built-in provider.`);
  } else if (others.some((o) => o.id === p.id)) {
    problems.push(`There's already a provider named "${p.id}".`);
  }
  if (!PROVIDER_KINDS.some((k) => k.kind === p.kind && !k.builtin)) {
    problems.push("Choose what kind of provider it is.");
  }
  const need = (value: string | undefined, sentence: string) => {
    if (!value?.trim()) problems.push(sentence);
  };
  for (const [field, name] of [
    [p.apiKeySecret, "API key"],
    [p.awsAccessKeySecret, "AWS access key"],
    [p.awsSecretKeySecret, "AWS secret key"],
    [p.keySecret, "service account key"],
  ] as const) {
    if (field && !SECRET_NAME.test(field)) {
      problems.push(`The ${name} secret name may only contain letters, digits and _.`);
    }
  }
  const fallback = p.refusalFallback?.trim() ?? "";
  if (fallback && !/^[A-Za-z0-9][\w.:@/-]*$/.test(fallback)) {
    problems.push(`The fallback model "${fallback}" isn't a model id.`);
  }
  switch (p.kind) {
    case "bedrock":
      need(p.region, "Enter the AWS region, such as us-east-1.");
      if (Boolean(p.awsAccessKeySecret) !== Boolean(p.awsSecretKeySecret)) {
        problems.push("Give both AWS key secrets, or neither to use the usual AWS credentials.");
      }
      break;
    case "vertex":
      need(p.projectId, "Enter the Google Cloud project's id.");
      need(p.region, 'Enter the region, such as "global".');
      break;
    case "foundry":
      if (!p.resource?.trim() && !p.baseUrl?.trim()) {
        problems.push("Enter the Foundry resource's name, or the deployment's address.");
      }
      need(p.apiKeySecret, "Enter the secret that holds the API key.");
      break;
    case "openai":
      if (!/^https?:\/\/\S+$/.test(p.baseUrl?.trim() ?? "")) {
        problems.push("Enter the API's address, such as https://api.openai.com/v1.");
      }
      need(p.defaultModel, "Enter the model nodes use when they don't choose one.");
      break;
    case "gemini":
      need(p.apiKeySecret, "Enter the secret that holds the API key.");
      need(p.defaultModel, "Enter the model nodes use when they don't choose one, such as gemini-2.5-flash.");
      break;
  }
  return problems;
}
