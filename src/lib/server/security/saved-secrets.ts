// Secrets entered in the app, kept in secrets.json next to the workflows folder (readable only by its owner; not
// encrypted, like .env). They're put into the environment, where everything that uses a secret reads it, so a new
// value works at once. What the environment or .env sets wins: a saved value never replaces it.
import { readFileSync } from "node:fs";
import path from "node:path";
import { CLAUDE_KEY_VARIABLE, MAX_SECRET_CHARACTERS, SECRET_NAME, SECRET_PREFIX } from "#lib/common/constants";
import type { SecretSummary } from "#lib/common/types";
import { dataPath } from "#lib/server/storage/data-path.ts";
import { JsonMapFile } from "#lib/server/storage/json-map-file.ts";

/** A secret that can't be saved as it is; the message says what to fix. */
export class SecretError extends Error {}

/** SECRETS_FILE overrides where secrets are kept. */
export const secretsFile = () =>
  process.env.SECRETS_FILE
    ? path.resolve(process.env.SECRETS_FILE)
    : path.join(path.dirname(dataPath("WORKFLOWS_DIR", "data/workflows")), "secrets.json");

const saved = new JsonMapFile<string>(secretsFile, "secrets");

/**
 * The variables this app put into the environment itself. Kept on globalThis, like the environment, so that a
 * dev-server reload doesn't take them for the person's own.
 */
const fromApp: Set<string> = ((globalThis as { __savedSecrets?: Set<string> }).__savedSecrets ??= new Set());

/** Only secrets may be saved: any other variable could change how the app or the programs it starts behave. */
const isSecret = (variable: string) =>
  variable === CLAUDE_KEY_VARIABLE ||
  (variable.startsWith(SECRET_PREFIX) && SECRET_NAME.test(variable.slice(SECRET_PREFIX.length)));

const isFromEnvironment = (variable: string) => Boolean(process.env[variable]) && !fromApp.has(variable);

function use(
  variable: string,
  value: string,
) {
  if (!isFromEnvironment(variable)) {
    process.env[variable] = value;
    fromApp.add(variable);
  }
}

/** Puts the saved secrets into the environment. Called once, after .env is loaded. */
export function loadSavedSecrets(): void {
  let all: unknown;
  try {
    all = JSON.parse(readFileSync(secretsFile(), "utf8"));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      // Not the error itself: a JSON error quotes the text around the mistake.
      console.error(`Couldn't read the saved secrets in ${secretsFile()}, so none of them are set.`);
    }

    return;
  }

  for (const [variable, value] of Object.entries(all ?? {})) {
    if (
      isSecret(variable) &&
      typeof value === "string" &&
      value
    ) {
      use(variable, value);
    }
  }
}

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

  await saved.update(variable, () => trimmed);
  use(variable, trimmed);
}

/** Forgets a saved secret. One that the environment sets stays set. */
export async function deleteSecret(variable: string): Promise<void> {
  await saved.update(variable, () => undefined);

  if (fromApp.delete(variable)) {
    delete process.env[variable];
  }
}

/** Every secret that's set, by name, without values. */
export async function listSecrets(): Promise<SecretSummary[]> {
  const inFile = new Set(Object.keys(await saved.readAll()));
  return Object.keys(process.env)
    .filter((variable) => isSecret(variable) && process.env[variable])
    .sort()
    .map((variable) => ({
      variable,
      source: isFromEnvironment(variable) ? "environment" : "app",
      shadowed: isFromEnvironment(variable) && inFile.has(variable),
    }));
}
