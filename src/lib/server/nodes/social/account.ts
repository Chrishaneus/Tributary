import type { AccountProvider } from "#lib/common/types.ts";
import { PROVIDERS } from "#lib/server/accounts/providers.ts";
import { accessToken } from "#lib/server/accounts/connect.ts";
import type { StoredAccount } from "#lib/server/accounts/store.ts";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";

const STARTS_WITH_VOWEL_SOUND = /^(X\b|[AEIOU])/;

/** "an X account", "a Reddit account": X is said "ex". */
const anAccount = (name: string) => `${STARTS_WITH_VOWEL_SOUND.test(name) ? "an" : "a"} ${name} account`;

/** The node's account and a working token for it; the account must be one of `provider`'s. */
export async function accountFor({
  key,
  provider,
  policy,
  signal,
}: {
  key: string;
  provider: AccountProvider;
  policy: NetworkPolicy;
  signal: AbortSignal;
}): Promise<{
  account: StoredAccount;
  token: string;
}> {
  const name = PROVIDERS[provider].name;
  if (!key.trim()) {
    throw new Error(`Choose ${anAccount(name)} in the node's settings.`);
  }

  if (!key.startsWith(`${provider}:`)) {
    throw new Error(`The chosen account isn't ${anAccount(name)}.`);
  }

  return accessToken(key, policy, signal);
}
