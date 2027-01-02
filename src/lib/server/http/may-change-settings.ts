import { isFromThisMachine } from "#lib/server/security";
import { APP_PASSWORD } from "$app/env/private";
import type { RequestEvent } from "@sveltejs/kit";

/** Who sent a request. Unknown when ADDRESS_HEADER names a header the proxy doesn't send. */
export function clientAddressOf({ getClientAddress }: Pick<RequestEvent, "getClientAddress">): string {
  try {
    return getClientAddress();
  } catch {
    return "unknown";
  }
}

/**
 * Whether this request may change MCP servers, providers, repositories, secrets and settings, which decide what runs on
 * this machine and where secrets go. With a password, whoever is signed in may; without one, only this machine.
 */
export const mayChangeSettings = (event: Pick<RequestEvent, "request" | "getClientAddress">): boolean =>
  Boolean(APP_PASSWORD) || isFromThisMachine(event.request.headers.get("host"), clientAddressOf(event));
