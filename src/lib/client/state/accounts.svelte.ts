import { api } from "#lib/client/api/endpoints.ts";
import type { AccountSummary, ProviderStatus } from "#lib/common/types";

/** Connected social accounts, for the settings page and the social nodes' account lists. */
export const accounts = $state<{
  list: AccountSummary[];
  providers: ProviderStatus[];
  loaded: boolean;
  error: string;
}>({
  list: [],
  providers: [],
  loaded: false,
  error: "",
});

/** Fetches the accounts again. */
export async function loadAccounts(): Promise<void> {
  try {
    const response = await api.listAccounts();

    accounts.list = response.accounts;
    accounts.providers = response.providers;
    accounts.error = "";
  } catch (error) {
    accounts.error = (error as Error).message;
  } finally {
    accounts.loaded = true;
  }
}
