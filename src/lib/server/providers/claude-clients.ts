// Clients for Claude on the clouds, through the Anthropic SDK's own client for each (setup checked against
// Anthropic's SDK documentation, December 2026). Nodes keep Anthropic's model ids, such as
// claude-opus-5-5; each cloud's id is worked out here.
import { DEFAULT_REFUSAL_FALLBACK, REFUSAL_FALLBACK_OFF } from "#lib/common/constants";
import type { ProviderConfig, ProviderKind } from "#lib/common/providers";
import { getClient } from "#lib/server/claude/client-instance.ts";
import {
  CLOUD_PLATFORM_SCOPE,
  googleToken,
  parseServiceAccountKey,
} from "#lib/server/nodes/cloud/google-auth.ts";
import type { ClaudeClient } from "#lib/server/providers/types.ts";
import { requireSecret, type NetworkPolicy } from "#lib/server/security";
import { AnthropicBedrock, AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import AnthropicFoundry from "@anthropic-ai/foundry-sdk";
import Anthropic, { betaRefusalFallbackMiddleware } from "@anthropic-ai/sdk";
import { AnthropicVertex } from "@anthropic-ai/vertex-sdk";
import { OAuth2Client } from "google-auth-library";

/** Models Amazon Bedrock serves only on bedrock-runtime (not the Mantle endpoint), with a global. prefix. */
const BEDROCK_RUNTIME_ONLY = new Set(["claude-opus-5-6", "claude-sonnet-5-6", "claude-fable-5-2", "claude-mythos-5-2"]);

/**
 * The cloud's id for an Anthropic model id. Bedrock prefixes anthropic. (or global.anthropic. for models
 * only bedrock-runtime serves); Vertex AI and Foundry use the plain id (a Foundry deployment is usually
 * named after its model). An id that already has a prefix, such as us.anthropic.…, is used as it is.
 */
export function platformModelId(
  kind: ProviderKind,
  id: string,
): string {
  if (kind !== "bedrock" || id.includes(".")) {
    return id;
  }

  return BEDROCK_RUNTIME_ONLY.has(id) ? `global.anthropic.${id}` : `anthropic.${id}`;
}

/** Anthropic's id for a cloud model id, for prices and model checks. */
export const anthropicModelId = (id: string) => id.replace(/^([a-z]+\.)?anthropic\./, "");

const secret = (name: string | undefined) => (name ? requireSecret(name, "provider credential") : undefined);

/** Whether a Bedrock request for `model` goes to bedrock-runtime (else to the Mantle endpoint). */
const onBedrockRuntime = (model: string) => !platformModelId("bedrock", model).startsWith("anthropic.");

/**
 * The model a request Claude declines on a cloud is sent to once more, in the cloud's ids: the
 * provider's choice, or Claude Opus 4.8. None when it's turned off, or when it's the request's own model.
 * On Bedrock the id suits the endpoint the request goes to: anthropic.… on Mantle, global.anthropic.… on
 * bedrock-runtime.
 */
export function refusalFallbackModel(
  provider: ProviderConfig,
  model: string,
): string | null {
  if (
    provider.kind !== "bedrock" &&
    provider.kind !== "vertex" &&
    provider.kind !== "foundry"
  ) {
    return null;
  }

  const chosen = provider.refusalFallback?.trim() || DEFAULT_REFUSAL_FALLBACK;
  if (chosen === REFUSAL_FALLBACK_OFF) {
    return null;
  }

  const id =
    provider.kind === "bedrock" && !chosen.includes(".")
      ? `${onBedrockRuntime(model) ? "global." : ""}anthropic.${chosen}`
      : chosen;

  return id === platformModelId(provider.kind, model) ? null : id;
}

type Fallbacks = { middleware?: ReturnType<typeof betaRefusalFallbackMiddleware>[] };

function bedrockClient(
  provider: ProviderConfig,
  model: string,
  fallbacks: Fallbacks,
): ClaudeClient {
  const apiKey = secret(provider.apiKeySecret);
  const accessKey = secret(provider.awsAccessKeySecret);
  const secretKey = secret(provider.awsSecretKeySecret);
  const id = platformModelId("bedrock", model);
  if (id.startsWith("anthropic.")) {
    const common = { awsRegion: provider.region, ...fallbacks };
    if (apiKey) {
      return new AnthropicBedrockMantle({
        ...common,
        apiKey,
      });
    }

    if (accessKey && secretKey) {
      return new AnthropicBedrockMantle({
        ...common,
        awsAccessKey: accessKey,
        awsSecretAccessKey: secretKey,
      });
    }

    return new AnthropicBedrockMantle(common);
  }

  // bedrock-runtime, for models the Mantle endpoint doesn't serve.
  const common = { awsRegion: provider.region, ...fallbacks };
  if (apiKey) {
    return new AnthropicBedrock({
      ...common,
      apiKey,
    });
  }

  if (accessKey && secretKey) {
    return new AnthropicBedrock({
      ...common,
      awsAccessKey: accessKey,
      awsSecretKey: secretKey,
    });
  }

  return new AnthropicBedrock(common);
}

/**
 * A service account key in a secret signs in like the Google Cloud node; without one, Google's application default
 * credentials (gcloud auth application-default login, or the machine's account).
 */
async function vertexClient({
  provider,
  signal,
  policy,
  fallbacks,
}: {
  provider: ProviderConfig;
  signal: AbortSignal;
  policy: () => NetworkPolicy;
  fallbacks: Fallbacks;
}): Promise<ClaudeClient> {
  const keyText = secret(provider.keySecret);
  let authClient: OAuth2Client | undefined;
  if (keyText) {
    const key = parseServiceAccountKey(keyText, provider.keySecret!);

    authClient = new OAuth2Client();
    // Asked at every request, since a token lasts an hour and an Agent can run for longer. googleToken keeps it until then.
    authClient.refreshHandler = async () => ({
      access_token: await googleToken({
        key,
        want: { scope: CLOUD_PLATFORM_SCOPE },
        signal,
        policy: policy(),
      }),
      expiry_date: Date.now(),
    });
    // A wrong key is said here, in Google's words, rather than as a failed connection.
    await authClient.getRequestHeaders();
  }

  return new AnthropicVertex({
    projectId: provider.projectId,
    region: provider.region,
    ...(authClient ? { authClient } : {}),
    ...fallbacks,
  });
}

/**
 * A client for a Claude provider and model. On the clouds, a declined request is sent once more to the
 * provider's refusal fallback model through the SDK's client-side middleware, since server-side fallbacks
 * are only on the Claude API.
 */
export async function claudeClient({
  provider,
  model,
  signal,
  policy,
}: {
  provider: ProviderConfig;
  model: string;
  signal: AbortSignal;
  /** The app's network rules, for Vertex AI's sign-in with a service account key. */
  policy: () => NetworkPolicy;
}): Promise<ClaudeClient> {
  const fallback = refusalFallbackModel(provider, model);
  const fallbacks = fallback ? { middleware: [betaRefusalFallbackMiddleware([{ model: fallback }])] } : {};
  switch (provider.kind) {
    case "anthropic":
      return getClient();
    case "bedrock":
      return bedrockClient(provider, model, fallbacks);
    case "vertex":
      return vertexClient({
        provider,
        signal,
        policy,
        fallbacks,
      });
    case "foundry":
      return new AnthropicFoundry({
        apiKey: secret(provider.apiKeySecret),
        // A deployment hosted on Anthropic has its own address instead of a resource name.
        ...(provider.baseUrl ? { baseURL: provider.baseUrl, resource: null } : { resource: provider.resource }),
        ...fallbacks,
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
export function webToolsFor(
  kind: ProviderKind,
  webSearch: boolean,
  webFetch: boolean,
): Anthropic.Beta.BetaToolUnion[] {
  const tools: Anthropic.Beta.BetaToolUnion[] = [];
  const unsupported = (what: string) => {
    throw new Error(`${what} isn't available on this provider. Turn it off, or choose another provider.`);
  };
  if (webSearch) {
    if (kind === "anthropic") {
      tools.push({
        type: "web_search_20260318",
        name: "web_search",
        max_uses: 5,
      });
    } else if (kind === "vertex" || kind === "foundry") {
      tools.push({
        type: "web_search_20250305",
        name: "web_search",
        max_uses: 5,
      });
    } else {
      unsupported("Web search");
    }
  }

  if (webFetch) {
    if (kind === "anthropic") {
      tools.push({
        type: "web_fetch_20260318",
        name: "web_fetch",
        max_uses: 5,
      });
    } else if (kind === "foundry") {
      tools.push({
        type: "web_fetch_20250910",
        name: "web_fetch",
        max_uses: 5,
      });
    } else {
      unsupported("Web fetch");
    }
  }

  return tools;
}
