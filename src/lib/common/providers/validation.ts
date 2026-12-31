import { isBuiltinProvider, PROVIDER_KINDS } from "#lib/common/providers/catalog.ts";
import type { ProviderConfig, ProviderKind } from "#lib/common/providers/types.ts";
import { SECRET_NAME } from "#lib/common/secret-name.ts";

export const PROVIDER_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;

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
