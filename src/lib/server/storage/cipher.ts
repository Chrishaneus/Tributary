// How secrets, tokens and sign-ins are encrypted in the app's files: with the system's keychain in the desktop app,
// which offers it when it starts (see electron/main.js). The web app has none to use, and keeps them as they are.
import type { SecretCipher } from "#lib/server/storage/types.ts";

/** Marks an encrypted entry in a file. */
const PREFIX = "keychain:v1:";

const cipher = () => (globalThis as { __secretCipher?: SecretCipher }).__secretCipher;

export const canEncrypt = () => Boolean(cipher());

export const isSealed = (stored: unknown): stored is string => typeof stored === "string" && stored.startsWith(PREFIX);

/** An entry as it goes into the file: encrypted when that's possible and it isn't yet. */
export const seal = (entry: unknown): unknown => {
  const own = cipher();
  return own && !isSealed(entry) ? PREFIX + own.encrypt(JSON.stringify(entry)) : entry;
};

/** An entry from the file. Throws when it's encrypted and can't be read here. */
export function unseal(stored: unknown): unknown {
  if (!isSealed(stored)) {
    return stored;
  }

  const own = cipher();
  if (!own) {
    throw new Error("It was encrypted by the desktop app.");
  }

  return JSON.parse(own.decrypt(stored.slice(PREFIX.length)));
}
