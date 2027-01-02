// Settings of the whole app that can be changed in it, kept in settings.json next to the workflows folder.
import { APP_SETTINGS } from "#lib/common/constants";
import type { AppSettingName, AppSettings } from "#lib/common/types";
import { isFromEnvironment, SavedVariables } from "#lib/server/security/saved-variables.ts";
import { dataPath } from "#lib/server/storage/data-path.ts";
import path from "node:path";

export const settingsFile = () => path.join(path.dirname(dataPath("WORKFLOWS_DIR", "data/workflows")), "settings.json");

const isSetting = (variable: string) => APP_SETTINGS.some((name) => name === variable);

const saved = new SavedVariables({
  file: settingsFile,
  what: "settings",
  isAllowed: isSetting,
  isSecret: false,
});

/** Puts the saved settings into the environment. Called once, after .env is loaded. */
export const loadSavedSettings = () => saved.load();

/** Reads them again if the file was changed since. */
export const reloadSavedSettings = () => saved.reload();

/** Saves a setting, which works from then on, or goes back to having none when it's empty. */
export const changeSetting = (
  name: AppSettingName,
  value: string,
) => (value ? saved.save(name, value) : saved.remove(name));

/** Every setting as it is now, and whether the environment decides it. */
export const readSettings = (): AppSettings =>
  Object.fromEntries(
    APP_SETTINGS.map((name) => [name, { value: process.env[name] ?? "", isFixed: isFromEnvironment(name) }]),
  ) as AppSettings;
