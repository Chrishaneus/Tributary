import type {
  NetworkPolicy,
  RequestBody,
  AddressLookup,
  ResolvedAddress,
} from "#lib/server/security/types.ts";
import { lookup as dnsLookup } from "node:dns/promises";
import {
  BlockList,
  isIP,
  Socket,
  type LookupFunction,
} from "node:net";
import { Agent, Dispatcher1Wrapper } from "undici";

export class BlockedUrlError extends Error {}

/** IPv4 addresses reached through a NAT64 gateway, which puts them at the end of an IPv6 address. */
const NAT64_PREFIX = "64:ff9b::";
const NAT64_BITS = 96;

/** Adds IPv4 ranges to a list, also as NAT64 addresses. */
function addIpv4Ranges(
  list: BlockList,
  ranges: [network: string, bits: number][],
) {
  for (const [network, bits] of ranges) {
    list.addSubnet(network, bits, "ipv4");
    list.addSubnet(`${NAT64_PREFIX}${network}`, NAT64_BITS + bits, "ipv6");
  }
}

// Where clouds answer with a machine's credentials; always refused. Most use link-local addresses.
const metadata = new BlockList();

addIpv4Ranges(metadata, [
  ["169.254.0.0", 16],
  // Alibaba Cloud, Azure and Oracle Cloud.
  ["100.100.100.200", 32],
  ["168.63.129.16", 32],
  ["192.0.0.192", 32],
]);
metadata.addSubnet("fe80::", 10, "ipv6");
// AWS and Google Cloud over IPv6.
metadata.addAddress("fd00:ec2::254", "ipv6");
metadata.addAddress("fd20:ce::254", "ipv6");

const METADATA_HOSTS = new Set(["metadata.google.internal", "metadata", "instance-data", "instance-data.ec2.internal"]);

const privateRanges = new BlockList();

addIpv4Ranges(privateRanges, [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  // Multicast, and reserved addresses up to the broadcast address.
  ["224.0.0.0", 3],
]);
privateRanges.addAddress("::", "ipv6");
privateRanges.addAddress("::1", "ipv6");
privateRanges.addSubnet("fc00::", 7, "ipv6");
privateRanges.addSubnet("fec0::", 10, "ipv6");
privateRanges.addSubnet("ff00::", 8, "ipv6");

/** The IPv4 address inside an IPv4-mapped IPv6 address (::ffff:10.0.0.1), or the address itself. */
const unmap = (address: string) => address.replace(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i, "$1");

function category(address: string): "metadata" | "private" | "public" {
  const ip = unmap(address);
  const type = isIP(ip) === 6 ? "ipv6" : "ipv4";
  if (metadata.check(ip, type)) {
    return "metadata";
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

const defaultLookup: AddressLookup = (host) => dnsLookup(host, { all: true });

/** A URL's host without the brackets of an IPv6 address or the final dot of a full name. */
const hostOf = (url: URL) =>
  url.hostname
    .replace(/^\[|\]$/g, "")
    .replace(/\.$/, "")
    .toLowerCase();

/** Throws BlockedUrlError when the policy doesn't allow connecting to this address. */
function checkAddress(
  host: string,
  address: string,
  policy: NetworkPolicy,
) {
  const kind = category(address);
  if (kind === "metadata") {
    throw new BlockedUrlError(`${host} is a link-local or cloud metadata address and can't be called.`);
  }

  if (kind === "private" && policy.blockPrivate) {
    throw new BlockedUrlError(`${host} is a private or local address, and HTTP_BLOCK_PRIVATE is on.`);
  }
}

/** Resolves a hostname; throws BlockedUrlError when any of its addresses isn't allowed. */
async function resolveAllowed(
  host: string,
  policy: NetworkPolicy,
  lookup: AddressLookup,
): Promise<ResolvedAddress[]> {
  const found = await lookup(host);
  for (const { address } of found) {
    checkAddress(host, address, policy);
  }

  return found;
}

/** Whether a URL is on one of these: a host on its usual port, "host:port", or "*.host" for its subdomains. */
function isOneOf(
  url: URL,
  hosts: string[],
): boolean {
  const host = hostOf(url);
  return hosts.some((entry) => {
    const [, subdomains, name, port = ""] = entry.match(/^(\*\.)?(.+?)(?::(\d+))?$/) ?? [];
    return url.port === port && (subdomains ? host.endsWith(`.${name}`) : host === name);
  });
}

/** Checks a hostname, or an address that's written out. What a name resolves to is up to guardedLookup. */
function checkHost(
  host: string,
  policy: NetworkPolicy,
) {
  if (policy.allowedHosts.length && !hostAllowed(host, policy.allowedHosts)) {
    throw new BlockedUrlError(`${host} isn't in HTTP_ALLOWED_HOSTS, the hosts allowed under Settings › Web access.`);
  }

  if (METADATA_HOSTS.has(host)) {
    throw new BlockedUrlError(`${host} is a cloud metadata address and can't be called.`);
  }

  if (isIP(host)) {
    checkAddress(host, host, policy);
  }
}

/**
 * Checks what a URL itself says: its protocol, its hostname, and its address when that's written out.
 * Throws BlockedUrlError. What a hostname resolves to is checked when connecting, by guardedLookup.
 */
export function checkUrl(
  url: URL,
  policy: NetworkPolicy,
): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new BlockedUrlError(`Only http and https URLs can be called (got ${url.protocol}).`);
  }

  if (policy.onlyHosts && !isOneOf(url, policy.onlyHosts)) {
    throw new BlockedUrlError(`${url.host} isn't one of the allowed hosts.`);
  }

  checkHost(hostOf(url), policy);
}

/**
 * The DNS lookup for a connection: resolves the name and refuses addresses the policy doesn't allow. The
 * connection then goes to the address that was checked, so a name can't answer differently the second
 * time (DNS rebinding).
 */
export function guardedLookup(
  policy: NetworkPolicy,
  lookup: AddressLookup = defaultLookup,
): LookupFunction {
  return (
    host,
    options,
    callback,
  ) => {
    resolveAllowed(host, policy, lookup).then(
      (found) => (options.all ? callback(null, found) : callback(null, found[0].address, found[0].family)),
      (error: NodeJS.ErrnoException) => callback(error, ""),
    );
  };
}

/**
 * Throws BlockedUrlError when the policy doesn't allow calling this URL, for calls that other programs or
 * libraries make. Calls the app makes itself use guardedFetch, which checks the connection too.
 */
export async function assertAllowed(
  url: URL,
  policy: NetworkPolicy,
  lookup: AddressLookup = defaultLookup,
): Promise<void> {
  checkUrl(url, policy);
  const host = hostOf(url);
  if (!isIP(host)) {
    await resolveAllowed(host, policy, lookup);
  }
}

/** A name as `hostOf` writes it: no final dot, lower case. */
const plainHost = (host: string) => host.replace(/\.$/, "").toLowerCase();

/**
 * A connection for libraries that take a socket and connect it themselves, such as those for Postgres and
 * email. It fails with BlockedUrlError when the policy doesn't allow the server, and goes to the address
 * that was checked.
 */
export class GuardedSocket extends Socket {
  readonly #policy: NetworkPolicy;

  constructor(policy: NetworkPolicy) {
    super();
    this.#policy = policy;
  }

  /** Connects to a port of a server, or to a Unix socket on this computer. */
  override connect(...options: unknown[]): this {
    const [target, host, whenConnected] = options;
    const isPort = typeof target === "number" || /^\d+$/.test(String(target));

    try {
      if (!isPort && typeof target !== "string") {
        throw new TypeError("A guarded socket connects to a port and host, or to the path of a Unix socket.");
      }

      const server = isPort && typeof host === "string" ? host : "127.0.0.1";

      checkHost(plainHost(server), this.#policy);
      if (!isPort) {
        return super.connect({ path: target as string });
      }

      return super.connect(
        {
          port: Number(target),
          host: server,
          lookup: guardedLookup(this.#policy),
        },
        typeof whenConnected === "function" ? (whenConnected as () => void) : undefined,
      );
    } catch (error) {
      return this.destroy(error as Error);
    }
  }
}

/** One connection pool per policy, whose connections were all checked against it. */
const agents = new Map<string, Dispatcher1Wrapper>();

function agentFor(policy: NetworkPolicy): Dispatcher1Wrapper {
  const key = JSON.stringify(policy);
  let agent = agents.get(key);
  if (!agent) {
    // Node's own fetch is made for undici 7; the wrapper lets it use an agent of undici 8.
    agent = new Dispatcher1Wrapper(new Agent({ connect: { lookup: guardedLookup(policy) } }));
    agents.set(key, agent);
  }

  return agent;
}

/** One request, without following redirects, over a connection that was checked. */
export async function fetchOnce(
  url: URL,
  init: RequestInit,
  policy: NetworkPolicy,
): Promise<Response> {
  checkUrl(url, policy);
  await policy.beforeRequest?.({
    method: init.method ?? "GET",
    url,
  });
  try {
    return await fetch(url, { ...init, redirect: "manual", dispatcher: agentFor(policy) } as RequestInit);
  } catch (error) {
    const { cause } = error as Error;
    throw cause instanceof BlockedUrlError ? cause : error;
  }
}

const MAX_REDIRECTS = 5;

/** Headers that never hold a credential. Any other, such as PRIVATE-TOKEN or one a node sets, might. */
const HARMLESS_HEADERS = new Set([
  "accept",
  "accept-language",
  "cache-control",
  "content-language",
  "content-type",
  "user-agent",
]);

/**
 * fetch() that checks every URL, including each redirect, against the policy. When a redirect leaves the
 * original site, only harmless headers go along.
 */
export async function guardedFetch(
  input: string,
  init: {
    method: string;
    headers: Record<string, string>;
    body?: RequestBody;
    signal: AbortSignal;
  },
  policy: NetworkPolicy,
): Promise<Response> {
  let url = new URL(input);
  let { method, body } = init;
  let headers = { ...init.headers };
  const origin = url.origin;

  for (let hop = 0; ; hop++) {
    const response = await fetchOnce(
      url,
      {
        method,
        headers,
        body,
        signal: init.signal,
      },
      policy,
    );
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
      headers = Object.fromEntries(Object.entries(headers).filter(([key]) => HARMLESS_HEADERS.has(key.toLowerCase())));
    }
  }
}
