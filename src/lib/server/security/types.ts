import type { BlockedUrlError } from "#lib/server/security/network-guard.ts";

/** What HTTP nodes may reach. */
export interface NetworkPolicy {
  /** Refuse loopback and private-network addresses (resolving hostnames to check). */
  blockPrivate: boolean;
  /** When non-empty, only these hosts (and their subdomains) may be called. */
  allowedHosts: string[];
  /** When set, only these may be called besides: "host" on its usual port, "host:port", or "*.host" for its subdomains. */
  onlyHosts?: string[];
  /** Called before each request, redirects included; throws BlockedUrlError to refuse it, or waits. */
  beforeRequest?: (request: { method: string; url: URL }) => Promise<void>;
}

/** See startGuardedProxy. */
export interface GuardedProxy {
  /** The proxy's address, for the browser. */
  url: string;
  /** Why the last refused request was refused, to explain a page that didn't load. */
  lastRefusal: () => BlockedUrlError | undefined;
  close: () => void;
}

/** What a request can send. A form with files gets its content type from fetch. */
export type RequestBody = string | Uint8Array<ArrayBuffer> | FormData;

export interface ResolvedAddress {
  address: string;
  family: number;
}

export type AddressLookup = (host: string) => Promise<ResolvedAddress[]>;

export interface WrongPasswords {
  count: number;
  since: number;
}

/** Encrypts text with a key that only this person's system account can use. Both sides of it are plain strings. */
export interface SecretCipher {
  encrypt: (text: string) => string;
  decrypt: (text: string) => string;
}
