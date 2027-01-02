import type { NetworkPolicy } from "#lib/server/security/types.ts";

/** What HTTP, Git and Browser nodes may reach, from HTTP_BLOCK_PRIVATE and HTTP_ALLOWED_HOSTS as they are now. */
export const networkPolicy = (): NetworkPolicy => ({
  blockPrivate: ["1", "true"].includes(process.env.HTTP_BLOCK_PRIVATE ?? ""),
  allowedHosts: (process.env.HTTP_ALLOWED_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean),
});
