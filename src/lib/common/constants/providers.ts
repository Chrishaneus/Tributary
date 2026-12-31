import type { ProviderKind } from "#lib/common/providers/types.ts";

export const BUILTIN_PROVIDERS = ["anthropic", "claude-code"] as const;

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

/** The refusal fallback the clouds use when none is chosen, and the value that turns it off. */
export const DEFAULT_REFUSAL_FALLBACK = "claude-opus-4-8";

export const REFUSAL_FALLBACK_OFF = "off";

export const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A model's id: Anthropic's, or a cloud's, such as "us.anthropic.claude-opus-4-8-v1:0". */
export const MODEL_ID = /^[A-Za-z0-9][\w.:@/-]*$/;

export const HTTP_ADDRESS = /^https?:\/\/\S+$/;

/** The fields that name a secret, as messages call them. */
export const SECRET_FIELDS = [
  ["apiKeySecret", "API key"],
  ["awsAccessKeySecret", "AWS access key"],
  ["awsSecretKeySecret", "AWS secret key"],
  ["keySecret", "service account key"],
] as const;
