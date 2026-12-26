// Clients for Claude on the clouds, through the Anthropic SDK's own client for each (setup checked against
// Anthropic's SDK documentation, December 2026). Nodes keep Anthropic's model ids, such as
// claude-opus-5-5; each cloud's id is worked out here.
import Anthropic, { betaRefusalFallbackMiddleware } from "@anthropic-ai/sdk";
import { AnthropicBedrock, AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import AnthropicFoundry from "@anthropic-ai/foundry-sdk";
import { AnthropicVertex } from "@anthropic-ai/vertex-sdk";
import { getClient } from "#lib/server/claude/client-instance.ts";
import { CLOUD_PLATFORM_SCOPE, googleToken, parseServiceAccountKey } from "#lib/server/nodes/cloud/google-auth.ts";
import { fillSecrets } from "#lib/server/security/secrets.ts";
import type { NetPolicy } from "#lib/server/security/network-guard.ts";
import type { ProviderConfig, ProviderKind } from "#lib/common/providers.ts";

/** What this app calls on a client: the beta Messages API. */
export interface ClaudeClient {
  beta: { messages: Pick<Anthropic.Beta.Messages, "stream" | "create"> };
}

/** Models Amazon Bedrock serves only on bedrock-runtime (not the Mantle endpoint), with a global. prefix. */
const BEDROCK_RUNTIME_ONLY = new Set(["claude-opus-5-6", "claude-sonnet-5-6", "claude-fable-5-2", "claude-mythos-5-2"]);

/**
 * The cloud's id for an Anthropic model id. Bedrock prefixes anthropic. (or global.anthropic. for models
 * only bedrock-runtime serves); Vertex AI and Foundry use the plain id (a Foundry deployment is usually
 * named after its model). An id that already has a prefix, such as us.anthropic.…, is used as it is.
 */
export function platformModelId(kind: ProviderKind, id: string): string {
  if (kind !== "bedrock" || id.includes(".")) return id;
  return BEDROCK_RUNTIME_ONLY.has(id) ? `global.anthropic.${id}` : `anthropic.${id}`;
}

/** Anthropic's id for a cloud model id, for prices and model checks. */
export const anthropicModelId = (id: string) => id.replace(/^([a-z]+\.)?anthropic\./, "");

const secret = (name: string | undefined) => (name ? fillSecrets(`{{secret.${name}}}`) : undefined);

/** The model refused requests fall back to on the clouds, which don't offer server-side fallbacks. */
const REFUSAL_FALLBACK = "claude-opus-4-8";

/**
 * A client for a Claude provider and model. On the clouds, refusals fall back to Claude Opus 4.8 through
 * the SDK's client-side middleware, since server-side fallbacks are only on the Claude API.
 */
export async function claudeClient(
  provider: ProviderConfig,
  model: string,
  signal: AbortSignal,
  /** The app's network rules, for Vertex AI's sign-in with a service account key. */
  policy: () => NetPolicy,
): Promise<ClaudeClient> {
  const fallbackFor = (id: string) => ({ middleware: [betaRefusalFallbackMiddleware([{ model: id }])] });
  switch (provider.kind) {
    case "anthropic":
      return getClient();
    case "bedrock": {
      const apiKey = secret(provider.apiKeySecret);
      const accessKey = secret(provider.awsAccessKeySecret);
      const secretKey = secret(provider.awsSecretKeySecret);
      const id = platformModelId("bedrock", model);
      if (id.startsWith("anthropic.")) {
        return new AnthropicBedrockMantle({
          awsRegion: provider.region,
          ...(apiKey
            ? { apiKey }
            : accessKey && secretKey
              ? { awsAccessKey: accessKey, awsSecretAccessKey: secretKey }
              : {}),
          ...fallbackFor(platformModelId("bedrock", REFUSAL_FALLBACK)),
        });
      }
      // bedrock-runtime, for models the Mantle endpoint doesn't serve.
      const common = { awsRegion: provider.region, ...fallbackFor(`global.anthropic.${REFUSAL_FALLBACK}`) };
      if (apiKey) return new AnthropicBedrock({ ...common, apiKey });
      if (accessKey && secretKey)
        return new AnthropicBedrock({ ...common, awsAccessKey: accessKey, awsSecretKey: secretKey });
      return new AnthropicBedrock(common);
    }
    case "vertex": {
      // A service account key in a secret signs in like the Google Cloud node; without one, Google's
      // application default credentials (gcloud auth application-default login, or the machine's account).
      const keyText = secret(provider.keySecret);
      const accessToken = keyText
        ? await googleToken(
            parseServiceAccountKey(keyText, provider.keySecret!),
            { scope: CLOUD_PLATFORM_SCOPE },
            signal,
            policy(),
          )
        : undefined;
      return new AnthropicVertex({
        projectId: provider.projectId,
        region: provider.region,
        ...(accessToken ? { accessToken } : {}),
        ...fallbackFor(REFUSAL_FALLBACK),
      });
    }
    case "foundry":
      return new AnthropicFoundry({
        apiKey: secret(provider.apiKeySecret),
        // A deployment hosted on Anthropic has its own address instead of a resource name.
        ...(provider.baseUrl ? { baseURL: provider.baseUrl, resource: null } : { resource: provider.resource }),
        ...fallbackFor(REFUSAL_FALLBACK),
      });
    default:
      throw new Error(`${provider.kind} doesn't run Claude through the Messages API.`);
  }
}

/**
 * Anthropic's web tools as each platform offers them (Anthropic's platform table, December 2026): the
 * current versions on the Claude API; basic web search only on Vertex AI; the basic versions on Foundry
 * (deployments hosted on Azure have only those); none on Bedrock.
 */
export function webToolsFor(kind: ProviderKind, webSearch: boolean, webFetch: boolean): Anthropic.Beta.BetaToolUnion[] {
  const tools: Anthropic.Beta.BetaToolUnion[] = [];
  const unsupported = (what: string) => {
    throw new Error(`${what} isn't available on this provider. Turn it off, or choose another provider.`);
  };
  if (webSearch) {
    if (kind === "anthropic") tools.push({ type: "web_search_20260318", name: "web_search", max_uses: 5 });
    else if (kind === "vertex" || kind === "foundry")
      tools.push({ type: "web_search_20250305", name: "web_search", max_uses: 5 });
    else unsupported("Web search");
  }
  if (webFetch) {
    if (kind === "anthropic") tools.push({ type: "web_fetch_20260318", name: "web_fetch", max_uses: 5 });
    else if (kind === "foundry") tools.push({ type: "web_fetch_20250910", name: "web_fetch", max_uses: 5 });
    else unsupported("Web fetch");
  }
  return tools;
}
