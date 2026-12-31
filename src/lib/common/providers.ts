// Providers: where Claude, Classify and Agent nodes send their requests. The Claude API and the Claude Code
// login are always there; the others are set up in Settings and kept in providers.json (addresses and the
// names of secrets only: keys stay in .env).

import { SECRET_NAME } from "#lib/common/secret-name.ts";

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
/** A model's id: Anthropic's, or a cloud's, such as "us.anthropic.claude-opus-4-8-v1:0". */
const MODEL_ID = /^[A-Za-z0-9][\w.:@/-]*$/;
const HTTP_ADDRESS = /^https?:\/\/\S+$/;

/** The fields that name a secret, as messages call them. */
const SECRET_FIELDS = [
  ["apiKeySecret", "API key"],
  ["awsAccessKeySecret", "AWS access key"],
  ["awsSecretKeySecret", "AWS secret key"],
  ["keySecret", "service account key"],
] as const;

/** A problem list with `sentence` in it when `value` is missing, or an empty one. */
const missing = (value: string | undefined, sentence: string): string[] => (value?.trim() ? [] : [sentence]);

function idProblems(id: string, others: ProviderConfig[]): string[] {
  if (!PROVIDER_ID.test(id)) return ["The name may only contain lowercase letters, digits and dashes."];
  if (isBuiltinProvider(id)) return [`"${id}" is a built-in provider.`];
  if (others.some((other) => other.id === id)) return [`There's already a provider named "${id}".`];

  return [];
}

function kindProblems(kind: ProviderKind): string[] {
  const known = PROVIDER_KINDS.some((entry) => entry.kind === kind && !entry.builtin);
  return known ? [] : ["Choose what kind of provider it is."];
}

function secretNameProblems(provider: ProviderConfig): string[] {
  const isBad = (name: string | undefined) => name && !SECRET_NAME.test(name);
  return SECRET_FIELDS.filter(([field]) => isBad(provider[field])).map(
    ([, label]) => `The ${label} secret name may only contain letters, digits and _.`,
  );
}

function fallbackProblems(refusalFallback: string | undefined): string[] {
  const fallback = refusalFallback?.trim() ?? "";
  if (fallback && !MODEL_ID.test(fallback)) {
    return [`The fallback model "${fallback}" isn't a model id.`];
  }
  return [];
}

function bedrockProblems(provider: ProviderConfig): string[] {
  const problems = missing(provider.region, "Enter the AWS region, such as us-east-1.");
  const hasOnlyOneAwsKey = Boolean(provider.awsAccessKeySecret) !== Boolean(provider.awsSecretKeySecret);
  if (hasOnlyOneAwsKey) {
    problems.push("Give both AWS key secrets, or neither to use the usual AWS credentials.");
  }

  return problems;
}

function foundryProblems(provider: ProviderConfig): string[] {
  return [
    ...missing(
      provider.resource?.trim() || provider.baseUrl,
      "Enter the Foundry resource's name, or the deployment's address.",
    ),
    ...missing(provider.apiKeySecret, "Enter the secret that holds the API key."),
  ];
}

function openaiProblems(provider: ProviderConfig): string[] {
  const problems: string[] = [];
  if (!HTTP_ADDRESS.test(provider.baseUrl?.trim() ?? "")) {
    problems.push("Enter the API's address, such as https://api.openai.com/v1.");
  }
  return [...problems, ...missing(provider.defaultModel, "Enter the model nodes use when they don't choose one.")];
}

/** Problems with the settings that only one kind of provider has. */
function settingsProblems(provider: ProviderConfig): string[] {
  switch (provider.kind) {
    case "bedrock":
      return bedrockProblems(provider);
    case "vertex":
      return [
        ...missing(provider.projectId, "Enter the Google Cloud project's id."),
        ...missing(provider.region, 'Enter the region, such as "global".'),
      ];
    case "foundry":
      return foundryProblems(provider);
    case "openai":
      return openaiProblems(provider);
    case "gemini":
      return [
        ...missing(provider.apiKeySecret, "Enter the secret that holds the API key."),
        ...missing(
          provider.defaultModel,
          "Enter the model nodes use when they don't choose one, such as gemini-2.5-flash.",
        ),
      ];
    default:
      return [];
  }
}

/** What's wrong with a provider's settings, if anything; one sentence each. */
export function providerProblems(provider: ProviderConfig, others: ProviderConfig[] = []): string[] {
  return [
    ...idProblems(provider.id, others),
    ...kindProblems(provider.kind),
    ...secretNameProblems(provider),
    ...fallbackProblems(provider.refusalFallback),
    ...settingsProblems(provider),
  ];
}
