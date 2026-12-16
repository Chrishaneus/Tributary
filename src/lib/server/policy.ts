import { HTTP_ALLOWED_HOSTS, HTTP_BLOCK_PRIVATE } from "$app/env/private";
import type { NetPolicy } from "./netguard";

/** What HTTP, Git and Browser nodes may reach, from HTTP_BLOCK_PRIVATE and HTTP_ALLOWED_HOSTS. */
export const netPolicy = (): NetPolicy => ({ blockPrivate: HTTP_BLOCK_PRIVATE, allowedHosts: HTTP_ALLOWED_HOSTS });
