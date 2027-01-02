import { api } from "#lib/client/api/endpoints.ts";
import type { SecretsAnswer } from "#lib/client/api/types.ts";

/** Which secrets are set, for the settings page and every field that names one. Never their values. */
export const secrets = $state<
  SecretsAnswer & {
    loaded: boolean;
    error: string;
  }
>({
  file: "",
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

/** Saves a secret in the app; throws with the reason when it can't. */
export const saveSecret = async (
  variable: string,
  value: string,
) => show(await api.saveSecret(variable, value));

export const deleteSecret = async (variable: string) => show(await api.deleteSecret(variable));
