// Secrets entered in the app, kept in secrets.json next to the workflows folder (readable only by its owner, and
// encrypted in the desktop app when the system has a keychain).
import {
  CLAUDE_KEY_VARIABLE,
  MAX_SECRET_CHARACTERS,
  MCP_TOKEN_VARIABLE,
  MIN_MCP_TOKEN_CHARACTERS,
  SECRET_NAME,
  SECRET_PREFIX,
} from "#lib/common/constants";
import type { SecretSummary } from "#lib/common/types";
import { isFromEnvironment, SavedVariables } from "#lib/server/security/saved-variables.ts";
import { dataPath } from "#lib/server/storage/data-path.ts";
import path from "node:path";

/** A secret that can't be saved as it is; the message says what to fix. */
export class SecretError extends Error {}

/** SECRETS_FILE overrides where secrets are kept. */
export const secretsFile = () =>
  process.env.SECRETS_FILE
    ? path.resolve(process.env.SECRETS_FILE)
    : path.join(path.dirname(dataPath("WORKFLOWS_DIR", "data/workflows")), "secrets.json");

const isSecret = (variable: string) =>
  variable === CLAUDE_KEY_VARIABLE ||
  variable === MCP_TOKEN_VARIABLE ||
  (variable.startsWith(SECRET_PREFIX) && SECRET_NAME.test(variable.slice(SECRET_PREFIX.length)));

const saved = new SavedVariables({
  file: secretsFile,
  what: "secrets",
  isAllowed: isSecret,
  isSecret: true,
});

/** Puts the saved secrets into the environment. Called once, after .env is loaded. */
export const loadSavedSecrets = () => saved.load();

/** Reads them again if the file was changed since. */
export const reloadSavedSecrets = () => saved.reload();

/** Saves a secret, which works from then on. */
export async function saveSecret(
  variable: string,
  value: string,
): Promise<void> {
  const trimmed = value.trim();
  if (!isSecret(variable)) {
    throw new SecretError("A secret's name may only contain letters, digits and _.");
  }

  if (!trimmed) {
    throw new SecretError("Enter the secret's value.");
  }

  if (trimmed.length > MAX_SECRET_CHARACTERS || trimmed.includes("\0")) {
    throw new SecretError(`A secret can be up to ${MAX_SECRET_CHARACTERS.toLocaleString("en")} characters of text.`);
  }

  // Whoever has it can run workflows, so it mustn't be easy to guess.
  if (
    variable === MCP_TOKEN_VARIABLE &&
    (trimmed.length < MIN_MCP_TOKEN_CHARACTERS || /\s/.test(trimmed))
  ) {
    throw new SecretError(`The token needs at least ${MIN_MCP_TOKEN_CHARACTERS} characters, without spaces.`);
  }

  await saved.save(variable, trimmed);
}

/** Forgets a saved secret. One that the environment sets stays set. */
export const deleteSecret = (variable: string) => saved.remove(variable);

/** The token MCP clients send to /mcp, which is off without one. */
export const mcpToken = (): string | undefined => process.env[MCP_TOKEN_VARIABLE] || undefined;

/** Every secret that's set, by name, without values. */
export async function listSecrets(): Promise<SecretSummary[]> {
  const inFile = await saved.names();
  return Object.keys(process.env)
    .filter((variable) => isSecret(variable) && process.env[variable])
    .sort()
    .map((variable) => ({
      variable,
      source: isFromEnvironment(variable) ? "environment" : "app",
      shadowed: isFromEnvironment(variable) && inFile.has(variable),
    }));
}
