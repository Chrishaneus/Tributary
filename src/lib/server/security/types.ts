/** What HTTP nodes may reach. */
export interface NetworkPolicy {
  /** Refuse loopback and private-network addresses (resolving hostnames to check). */
  blockPrivate: boolean;
  /** When non-empty, only these hosts (and their subdomains) may be called. */
  allowedHosts: string[];
}
