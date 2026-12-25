import { api } from "#lib/client/api.ts";
import type { AccountSummary, ProviderStatus } from "#lib/common/accounts.ts";

/** Connected social accounts, for the settings page and the social nodes' account lists. */
export const accounts = $state<{ list: AccountSummary[]; providers: ProviderStatus[]; loaded: boolean; error: string }>(
  {
    list: [],
    providers: [],
    loaded: false,
    error: "",
  },
);

/** Fetches the accounts again. */
export async function loadAccounts(): Promise<void> {
  try {
    const r = await api.listAccounts();
    accounts.list = r.accounts;
    accounts.providers = r.providers;
    accounts.error = "";
  } catch (err) {
    accounts.error = (err as Error).message;
  } finally {
    accounts.loaded = true;
  }
}
