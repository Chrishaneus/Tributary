import { SECRET_NAME, SECRET_PREFIX } from "#lib/common/constants";
import { loadSavedSecrets } from "#lib/server/security/saved-secrets.ts";
import { loadSavedSettings } from "#lib/server/security/saved-settings.ts";
import { existsSync } from "node:fs";

let loaded = false;

/**
 * Loads .env, which in development isn't in process.env, and then the secrets saved in the app. Once, and without
 * overriding variables that exist.
 */
export function ensureEnvLoaded() {
  if (loaded) {
    return;
  }

  loaded = true;
  if (existsSync(".env")) {
    process.loadEnvFile(".env");
  }

  loadSavedSecrets();
  loadSavedSettings();
}

/**
 * Replaces {{secret.NAME}} with the value of the SECRET_NAME environment variable. Throws when one is
 * missing, naming the variable but never showing a value.
 */
export function fillSecrets(
  text: string,
  env: Record<string, string | undefined> = process.env,
): string {
  if (!text.includes("{{")) {
    return text;
  }

  if (env === process.env) {
    ensureEnvLoaded();
  }

  return text.replace(/\{\{\s*secret\.([A-Za-z0-9_]+)\s*\}\}/g, (_match, name: string) => {
    const value = env[SECRET_PREFIX + name];
    if (value === undefined || value === "") {
      throw new Error(
        `The secret ${name} isn't set. Add it under Settings › Secrets, or as ${SECRET_PREFIX}${name} in .env.`,
      );
    }

    return value;
  });
}

/**
 * The value of the secret a setting names, such as a node's bot token secret. `what` says what it holds
 * ("bot token"), for messages. Throws, saying what to fix, when the name is empty or isn't a secret's
 * name, or the secret isn't set; never shows a value.
 */
export function requireSecret(
  name: string | undefined,
  what: string,
): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) {
    throw new Error(`Enter the name of the secret that holds the ${what}.`);
  }

  if (!SECRET_NAME.test(trimmed)) {
    throw new Error(`The ${what} secret's name "${trimmed}" may only contain letters, digits and _.`);
  }

  return fillSecrets(`{{secret.${trimmed}}}`);
}
