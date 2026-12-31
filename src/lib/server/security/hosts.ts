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
