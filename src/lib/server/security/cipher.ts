// How saved secrets are encrypted: with the system's keychain in the desktop app, which offers it when it starts (see
// electron/main.js). The web app has none to use, and keeps them as they are.
import type { SecretCipher } from "#lib/server/security/types.ts";

/** Marks an encrypted value in the file. */
const PREFIX = "keychain:v1:";

const cipher = () => (globalThis as { __secretCipher?: SecretCipher }).__secretCipher;

export const canEncrypt = () => Boolean(cipher());

export const isEncrypted = (stored: string) => stored.startsWith(PREFIX);

/** A value as it goes into the file. */
export const seal = (value: string): string => {
  const own = cipher();
  return own ? PREFIX + own.encrypt(value) : value;
};

/** A value from the file. Throws when it's encrypted and can't be read here. */
export function unseal(stored: string): string {
  if (!isEncrypted(stored)) {
    return stored;
  }

  const own = cipher();
  if (!own) {
    throw new Error("It was encrypted by the desktop app.");
  }

  return own.decrypt(stored.slice(PREFIX.length));
}
