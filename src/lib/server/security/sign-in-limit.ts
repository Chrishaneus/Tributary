import type { WrongPasswords } from "#lib/server/security/types.ts";
import { isIPv6 } from "node:net";

/** Wrong passwords one address may send before it has to wait. */
export const MAX_WRONG_PASSWORDS = 10;
const WINDOW_MS = 15 * 60 * 1000;
/** Addresses remembered at once; the oldest are forgotten first. */
const MAX_ADDRESSES = 10_000;

const wrongPasswords = new Map<string, WrongPasswords>();

/** One IPv6 user has a whole /64 network of addresses, so those count together. */
const networkOf = (address: string) =>
  isIPv6(address) && !address.includes(".") ? address.split(":").slice(0, 4).join(":") : address;

function current(
  network: string,
  now: number,
): WrongPasswords | undefined {
  const entry = wrongPasswords.get(network);
  return entry && now - entry.since < WINDOW_MS ? entry : undefined;
}

/** Whether this address has sent too many wrong passwords in the last 15 minutes. */
export const mustWait = (
  address: string,
  now = Date.now(),
): boolean => (current(networkOf(address), now)?.count ?? 0) >= MAX_WRONG_PASSWORDS;

export function countWrongPassword(
  address: string,
  now = Date.now(),
): void {
  const network = networkOf(address);
  const { count, since } = current(network, now) ?? { count: 0, since: now };

  // Added again at the end, so the first entry is always the oldest.
  wrongPasswords.delete(network);
  wrongPasswords.set(network, {
    count: count + 1,
    since,
  });

  if (wrongPasswords.size > MAX_ADDRESSES) {
    const [oldest] = wrongPasswords.keys();

    wrongPasswords.delete(oldest);
  }
}

export const forgetWrongPasswords = (address: string): void => {
  wrongPasswords.delete(networkOf(address));
};
