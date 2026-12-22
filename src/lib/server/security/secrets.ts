import { existsSync } from "node:fs";

/** Environment variables holding secrets start with this prefix: {{secret.GITHUB_TOKEN}} reads SECRET_GITHUB_TOKEN. */
export const SECRET_PREFIX = "SECRET_";

let loaded = false;

/** In development .env isn't in process.env; load it once (existing variables are never overridden). */
export function ensureEnvLoaded() {
  if (loaded) return;
  loaded = true;
  if (existsSync(".env")) process.loadEnvFile(".env");
}

/**
 * Replaces {{secret.NAME}} with the value of the SECRET_NAME environment variable. Throws when one is
 * missing, naming the variable but never showing a value.
 */
export function fillSecrets(text: string, env: Record<string, string | undefined> = process.env): string {
  if (!text.includes("{{")) return text;
  if (env === process.env) ensureEnvLoaded();
  return text.replace(/\{\{\s*secret\.([A-Za-z0-9_]+)\s*\}\}/g, (_match, name: string) => {
    const value = env[SECRET_PREFIX + name];
    if (value === undefined || value === "") {
      throw new Error(`The secret ${name} isn't set. Add ${SECRET_PREFIX}${name}=… to .env or the environment.`);
    }
    return value;
  });
}
