import { api } from "#lib/client/api/endpoints.ts";
import type { AppSettingName, AppSettings } from "#lib/common/types";

/** The app's own settings, for the sections of the settings page that change them. */
export const appSettings = $state<{
  canEdit: boolean;
  /** Undefined until they're loaded. */
  settings?: AppSettings;
  error: string;
}>({
  canEdit: false,
  error: "",
});

/** Fetches them for the sections on the page, which share one request. */
let loading: Promise<void> | undefined;

export function loadAppSettings(): Promise<void> {
  loading ??= api
    .getAppSettings()
    .then(
      (answer) => void Object.assign(appSettings, answer, { error: "" }),
      (error: Error) => void (appSettings.error = error.message),
    )
    .finally(() => (loading = undefined));

  return loading;
}

/** Changes some of them; throws with the reason when it can't. */
export async function saveAppSettings(changes: Partial<Record<AppSettingName, string>>): Promise<void> {
  Object.assign(appSettings, await api.saveAppSettings(changes));
}
