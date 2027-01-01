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
  /** Effort levels. */
  effort: boolean;
  /** Summaries of the model's thinking. */
  thinking: boolean;
  /** Text embeddings, for the Embeddings node. */
  embeddings: boolean;
}

/** The parts of a provider that say whose models it serves. */
export type ProviderAddress = Pick<ProviderConfig, "kind" | "baseUrl">;
