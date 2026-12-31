import { MOCK_CLAUDE } from "$app/env/private";
import { claudeCodeExecutable } from "#lib/server/claude/claude-code.ts";
import { listModels } from "#lib/server/claude/models.ts";
import { claudeClient, platformModelId } from "#lib/server/providers/claude-clients.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import type { ProviderConfig } from "#lib/common/providers/types.ts";

/** The model a cloud's test asks: the provider's first added model, else Claude Haiku 5.5 (the cheapest). */
const testModel = (provider: ProviderConfig) => provider.extraModels?.[0] ?? "claude-haiku-5-5";

/**
 * Tries a provider: lists its models where it has such a list (free), or else sends Claude a tiny request
 * (a few tokens, billed by the cloud). Returns a sentence saying what worked; throws saying what didn't.
 */
export async function testProvider(
  provider: ProviderConfig,
  signal = AbortSignal.timeout(30_000),
): Promise<string> {
  if (MOCK_CLAUDE) {
    return "Mock mode: nothing was sent.";
  }

  switch (provider.kind) {
    case "anthropic": {
      const list = await listModels();
      if (list.source !== "api") {
        throw new Error("Couldn't reach the Models API: check ANTHROPIC_API_KEY, or run `ant auth login`.");
      }

      return `Connected: ${list.models.length} models on offer.`;
    }
    case "claude-code":
      if (!claudeCodeExecutable()) {
        throw new Error("Claude Code isn't installed on this machine.");
      }

      return "Claude Code is installed. Sign in to it by running `claude`, then /login.";
    case "bedrock":
    case "vertex":
    case "foundry": {
      const model = testModel(provider);
      const client = await claudeClient({
        provider,
        model,
        signal,
        policy: networkPolicy,
      });
      const reply = await client.beta.messages.create(
        {
          model: platformModelId(provider.kind, model),
          max_tokens: 64,
          messages: [{ role: "user", content: "Reply with OK." }],
        },
        { signal },
      );

      return `Connected: ${reply.model} answered.`;
    }
    case "openai": {
      const { listOpenAIModels } = await import("#lib/server/providers/openai.ts");
      return `Connected: ${(await listOpenAIModels(provider, signal)).length} models on offer.`;
    }
    case "gemini": {
      const { listGeminiModels } = await import("#lib/server/providers/gemini.ts");
      return `Connected: ${(await listGeminiModels(provider, signal)).length} models on offer.`;
    }
  }
}
