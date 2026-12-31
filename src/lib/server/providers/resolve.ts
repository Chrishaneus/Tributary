import { signIn } from "#lib/server/claude/sign-in.ts";
import { builtinProviders, readProviders } from "#lib/server/providers/store.ts";
import { featuresOf, isBuiltinProvider, isClaudeKind } from "#lib/common/providers/catalog.ts";
import type { ProviderConfig, ProviderSummary } from "#lib/common/providers/types.ts";

/** The provider nodes use when they don't choose one: the one set in Settings, else as CLAUDE_SIGN_IN says. */
export async function defaultProviderId(): Promise<string> {
  const file = await readProviders();
  return file.default || (signIn() === "claude-login" ? "claude-code" : "anthropic");
}

/** A node's provider by its id; empty means the default. Throws when it isn't set up. */
export async function resolveProvider(id: string): Promise<ProviderConfig> {
  const wanted = id.trim() || (await defaultProviderId());
  const builtin = builtinProviders().find((provider) => provider.id === wanted);
  if (builtin) {
    return builtin;
  }

  const found = (await readProviders()).providers.find((provider) => provider.id === wanted);
  if (!found) {
    throw new Error(
      `The provider "${wanted}" isn't set up. Add it under Settings › Providers, or choose another in the node.`,
    );
  }

  return found;
}

export const summarize = (provider: ProviderConfig): ProviderSummary => ({
  ...provider,
  builtin: isBuiltinProvider(provider.id),
  claude: isClaudeKind(provider.kind),
  features: featuresOf(provider.kind),
});

/** Every provider, built-in ones first, with what each can do; and the default's id. */
export async function providerSummaries(): Promise<{
  default: string;
  resolvedDefault: string;
  providers: ProviderSummary[];
}> {
  const file = await readProviders();
  return {
    default: file.default,
    resolvedDefault: await defaultProviderId(),
    providers: [...builtinProviders(), ...file.providers].map(summarize),
  };
}
