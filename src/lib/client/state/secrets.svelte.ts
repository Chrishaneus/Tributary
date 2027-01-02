import { api } from "#lib/client/api/endpoints.ts";
import type { SecretsAnswer } from "#lib/client/api/types.ts";
import { accounts, loadAccounts } from "#lib/client/state/accounts.svelte.ts";
import { mcpServers, mcpServersChanged } from "#lib/client/state/mcp-servers.svelte.ts";
import { loadProviders, providers } from "#lib/client/state/model-list.svelte.ts";

/** Which secrets are set, for the settings page and every field that names one. Never their values. */
export const secrets = $state<
  SecretsAnswer & {
    loaded: boolean;
    error: string;
  }
>({
  file: "",
  isEncrypted: false,
  canEdit: false,
  secrets: [],
  loaded: false,
  error: "",
});

let loading: Promise<void> | undefined;

/** Fetches the secrets once; the fields on a page share one request. */
export function loadSecrets(): Promise<void> {
  loading ??= api.listSecrets().then(show, (error: Error) => {
    secrets.error = error.message;
    loading = undefined;
  });

  return loading;
}

function show(answer: SecretsAnswer) {
  Object.assign(secrets, answer, {
    loaded: true,
    error: "",
  });
}

/** Shows what a change left, here and in what depends on it: providers, accounts, and whether MCP clients may connect. */
async function afterChange(answer: SecretsAnswer) {
  show(answer);
  if (mcpServers.list) {
    mcpServersChanged();
  }

  await Promise.all([...(accounts.loaded ? [loadAccounts()] : []), ...(providers.loaded ? [loadProviders(true)] : [])]);
}

/** Saves a secret in the app; throws with the reason when it can't. */
export const saveSecret = async (
  variable: string,
  value: string,
) => afterChange(await api.saveSecret(variable, value));

export const deleteSecret = async (variable: string) => afterChange(await api.deleteSecret(variable));
