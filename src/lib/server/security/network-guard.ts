import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

/** What HTTP nodes may reach. */
export interface NetworkPolicy {
  /** Refuse loopback and private-network addresses (resolving hostnames to check). */
  blockPrivate: boolean;
  /** When non-empty, only these hosts (and their subdomains) may be called. */
  allowedHosts: string[];
}

export class BlockedUrlError extends Error {}

// Link-local covers cloud metadata endpoints such as 169.254.169.254; always refused.
const linkLocal = new BlockList();

linkLocal.addSubnet("169.254.0.0", 16, "ipv4");
linkLocal.addSubnet("fe80::", 10, "ipv6");

const METADATA_HOSTS = new Set(["metadata.google.internal", "metadata", "instance-data", "instance-data.ec2.internal"]);

const privateRanges = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.168.0.0", 16],
] as const) {
  privateRanges.addSubnet(net, bits, "ipv4");
}

privateRanges.addAddress("::", "ipv6");
privateRanges.addAddress("::1", "ipv6");
privateRanges.addSubnet("fc00::", 7, "ipv6");

/** The IPv4 address inside an IPv4-mapped IPv6 address (::ffff:10.0.0.1), or the address itself. */
const unmap = (address: string) => address.replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1");

function category(address: string): "link-local" | "private" | "public" {
  const ip = unmap(address);
  const type = isIP(ip) === 6 ? "ipv6" : "ipv4";
  if (linkLocal.check(ip, type)) {
    return "link-local";
  }

  if (privateRanges.check(ip, type)) {
    return "private";
  }

  return "public";
}

const hostAllowed = (
  host: string,
  allowed: string[],
) => allowed.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));

type Lookup = (host: string) => Promise<{ address: string }[]>;
const defaultLookup: Lookup = (host) => dnsLookup(host, { all: true });

/** Literal IPs are checked directly; hostnames are resolved only when private addresses are blocked. */
async function addressesToCheck(
  host: string,
  policy: NetworkPolicy,
  lookup: Lookup,
): Promise<string[]> {
  if (isIP(host)) {
    return [host];
  }

  if (!policy.blockPrivate) {
    return [];
  }

  const found = await lookup(host);

  return found.map((entry) => entry.address);
}

/** Throws BlockedUrlError when the policy doesn't allow calling this URL. */
export async function assertAllowed(
  url: URL,
  policy: NetworkPolicy,
  lookup: Lookup = defaultLookup,
): Promise<void> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BlockedUrlError(`Only http and https URLs can be called (got ${url.protocol}).`);
  }

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();

  if (policy.allowedHosts.length && !hostAllowed(host, policy.allowedHosts)) {
    throw new BlockedUrlError(`${host} isn't in HTTP_ALLOWED_HOSTS.`);
  }

  if (METADATA_HOSTS.has(host)) {
    throw new BlockedUrlError(`${host} is a cloud metadata address and can't be called.`);
  }

  for (const address of await addressesToCheck(host, policy, lookup)) {
    const kind = category(address);
    if (kind === "link-local") {
      throw new BlockedUrlError(`${host} is a link-local address (used by cloud metadata) and can't be called.`);
    }

    if (kind === "private" && policy.blockPrivate) {
      throw new BlockedUrlError(`${host} is a private or local address, and HTTP_BLOCK_PRIVATE is on.`);
    }
  }
}

const MAX_REDIRECTS = 5;
const SENSITIVE_HEADERS = ["authorization", "cookie", "proxy-authorization"];

/**
 * fetch() that checks every URL, including each redirect, against the policy. Credentials headers are
 * dropped when a redirect leaves the original site.
 */
export async function guardedFetch(
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: string;
    signal: AbortSignal;
  },
  policy: NetworkPolicy,
): Promise<Response> {
  let url = new URL(input);
  let { method, body } = init;
  let headers = { ...init.headers };
  const origin = url.origin;

  for (let hop = 0; ; hop++) {
    await assertAllowed(url, policy);
    const response = await fetch(url, {
      method,
      headers,
      body,
      signal: init.signal,
      redirect: "manual",
    });
    const location = response.headers.get("location");
    if (![301, 302, 303, 307, 308].includes(response.status) || !location) {
      return response;
    }

    if (hop >= MAX_REDIRECTS) {
      throw new Error(`Stopped after ${MAX_REDIRECTS} redirects.`);
    }

    url = new URL(location, url);

    // Like browsers: 303, and 301/302 after a POST, continue as a GET without a body.
    if (
      response.status === 303 ||
      ((response.status === 301 || response.status === 302) && method === "POST")
    ) {
      method = "GET";
      body = undefined;
    }

    if (url.origin !== origin) {
      headers = Object.fromEntries(
        Object.entries(headers).filter(([key]) => !SENSITIVE_HEADERS.includes(key.toLowerCase())),
      );
    }
  }
}
