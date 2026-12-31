import { HTTP_ALLOWED_HOSTS, HTTP_BLOCK_PRIVATE } from "$app/env/private";
import type { NetworkPolicy } from "#lib/server/security/network-guard.ts";

/** What HTTP, Git and Browser nodes may reach, from HTTP_BLOCK_PRIVATE and HTTP_ALLOWED_HOSTS. */
export const networkPolicy = (): NetworkPolicy => ({
  blockPrivate: HTTP_BLOCK_PRIVATE,
  allowedHosts: HTTP_ALLOWED_HOSTS,
});
