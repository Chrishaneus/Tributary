import type { WrongPasswords } from "#lib/server/security/types.ts";
import { isIPv6 } from "node:net";

/** Wrong passwords one address may send before it has to wait. */
export const MAX_WRONG_PASSWORDS = 10;
const WINDOW_MS = 15 * 60 * 1000;
/** Addresses remembered at once; the oldest are forgotten first. */
const MAX_ADDRESSES = 10_000;

const wrongPasswords = new Map<string, WrongPasswords>();

/** One IPv6 user has a whole /64 network of addresses, so those count together, however they're written. */
function networkOf(address: string): string {
  const [plain] = address.split("%");
  if (!isIPv6(plain) || plain.includes(".")) {
    return address.replace(/^::ffff:/i, "");
  }

  // As short as it can be, such as "2001:db8::1", where "::" stands for the groups that are zero.
  const [start, end] = new URL(`http://[${plain}]`).hostname.slice(1, -1).split("::");
  const groups = start ? start.split(":") : [];
  const last = end ? end.split(":") : [];
  const zeros = Array.from({ length: 8 - groups.length - last.length }, () => "0");

  return [...groups, ...zeros, ...last].slice(0, 4).join(":");
}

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
