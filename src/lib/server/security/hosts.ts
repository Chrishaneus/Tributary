import { isIP } from "node:net";

/**
 * Whether the Host a request was sent to is one that another website can't take over. A page can point its
 * own hostname at this machine (DNS rebinding), and the browser then treats the app as part of that site;
 * the Host header still has the site's name. An IP address, a name without a dot (localhost, a container's
 * name) and a .localhost or .local name can't be registered by a website, and `origin` is the app's own
 * public address (ORIGIN).
 */
export function isOwnHost(
  hostHeader: string | null,
  origin?: string,
): boolean {
  // Browsers always send one.
  if (hostHeader === null) {
    return true;
  }

  const address = `http://${hostHeader}`;
  if (!URL.canParse(address)) {
    return false;
  }

  const name = new URL(address).hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
  if (
    isIP(name) ||
    !name.includes(".") ||
    /\.(localhost|local)$/.test(name)
  ) {
    return true;
  }

  return origin !== undefined && URL.canParse(origin) && new URL(origin).hostname === name;
}

/** A Host header that names this machine: localhost, 127.x.x.x or [::1], with or without a port. */
const LOOPBACK_HOST = /^(localhost|127(?:\.\d{1,3}){3}|\[::1\])(:\d+)?$/i;
/** The address of a program on this machine. IPv4 ones can be written as IPv6. */
const LOOPBACK_ADDRESS = /^((::ffff:)?127(?:\.\d{1,3}){3}|::1)$/i;

/**
 * Whether a request was made on this machine, for changes that run programs or send secrets. Both are needed: a page
 * that points its own hostname here (DNS rebinding) connects from this machine, but the Host header gives it away; and a
 * program on another machine can send any Host header, but not from this machine's address.
 */
export const isFromThisMachine = (
  hostHeader: string | null,
  clientAddress: string,
): boolean => LOOPBACK_HOST.test(hostHeader ?? "") && LOOPBACK_ADDRESS.test(clientAddress);
