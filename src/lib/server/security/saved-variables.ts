// Variables saved in the app instead of .env, such as secrets. They're put into the environment, where everything
// that uses one reads it, so a new value works at once. What the environment or .env sets wins: a saved value never
// replaces it.
import {
  canEncrypt,
  isSealed,
  unseal,
} from "#lib/server/storage/cipher.ts";
import { JsonMapFile } from "#lib/server/storage/json-map-file.ts";
import { readFileSync } from "node:fs";

/**
 * The variables this app put into the environment itself. Kept on globalThis, like the environment, so that a
 * dev-server reload doesn't take them for the person's own.
 */
const fromApp: Set<string> = ((globalThis as { __savedSecrets?: Set<string> }).__savedSecrets ??= new Set());

export const isFromEnvironment = (variable: string) => Boolean(process.env[variable]) && !fromApp.has(variable);

function use(
  variable: string,
  value: string,
) {
  if (!isFromEnvironment(variable)) {
    process.env[variable] = value;
    fromApp.add(variable);
  }
}

export class SavedVariables {
  readonly #file: () => string;
  readonly #what: string;
  readonly #isAllowed: (variable: string) => boolean;
  readonly #isSecret: boolean;
  readonly #saved: JsonMapFile<string>;

  constructor({
    file,
    what,
    isAllowed,
    isSecret,
  }: {
    /** Read on each use, so a test can point it elsewhere. */
    file: () => string;
    /** What messages call them. */
    what: string;
    /** Any other variable could change how the app or the programs it starts behave, so it's never set. */
    isAllowed: (variable: string) => boolean;
    /** Whether values are encrypted where that's possible. */
    isSecret: boolean;
  }) {
    this.#file = file;
    this.#what = what;
    this.#isAllowed = isAllowed;
    this.#isSecret = isSecret;
    this.#saved = new JsonMapFile(file, what, isSecret);
  }

  /** Puts the saved ones into the environment. Called once, after .env is loaded. */
  load(): void {
    let all: unknown;
    try {
      all = JSON.parse(readFileSync(this.#file(), "utf8"));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
        // Not the error itself: a JSON error quotes the text around the mistake.
        console.error(`Couldn't read the saved ${this.#what} in ${this.#file()}, so none of them are set.`);
      }

      return;
    }

    for (const [variable, stored] of Object.entries((all ?? {}) as Record<string, unknown>)) {
      if (this.#isAllowed(variable)) {
        this.#loadOne(variable, stored);
      }
    }
  }

  #loadOne(
    variable: string,
    stored: unknown,
  ): void {
    try {
      const value = unseal(stored);
      if (typeof value !== "string" || !value) {
        return;
      }

      use(variable, value);
    } catch {
      console.error(`Couldn't decrypt the saved ${variable}, so it isn't set. Enter it again in the app.`);
      return;
    }

    // Saved before there was a keychain to use: writing it again encrypts it.
    if (
      this.#isSecret &&
      canEncrypt() &&
      !isSealed(stored)
    ) {
      this.#saved
        .update(variable, (current) => current)
        .catch((error: Error) => console.error(`Couldn't encrypt the saved ${variable}:`, error.message));
    }
  }

  /** Saves one, which works from then on. */
  async save(
    variable: string,
    value: string,
  ): Promise<void> {
    await this.#saved.update(variable, () => value);
    use(variable, value);
  }

  /** Forgets one. One that the environment sets stays set. */
  async remove(variable: string): Promise<void> {
    await this.#saved.update(variable, () => undefined);

    if (fromApp.delete(variable)) {
      delete process.env[variable];
    }
  }

  /** The names in the file, whether they're used or not. */
  async names(): Promise<Set<string>> {
    return new Set(Object.keys(await this.#saved.readAll()));
  }
}
