import { json } from "@sveltejs/kit";
import type { Handle, ServerInit } from "@sveltejs/kit/hooks";
import { building } from "$app/env";
import { startScheduler } from "#lib/server/scheduler.ts";

/** Starts scheduled workflows when the server starts (not while building). */
export const init: ServerInit = async () => {
  if (!building) await startScheduler();
};

/**
 * Rejects API calls that change data when they come from another site.
 * Browsers attach an Origin header to these requests; same-origin calls from this app pass.
 * Webhook calls are exempt: they come from other systems by design and carry a secret token instead.
 */
export const handle: Handle = async ({ event, resolve }) => {
  const origin = event.request.headers.get("origin");
  if (
    event.url.pathname.startsWith("/api/") &&
    !event.url.pathname.startsWith("/api/hooks/") &&
    event.request.method !== "GET" &&
    origin !== null &&
    origin !== event.url.origin
  ) {
    return json({ message: "Cross-site requests are not allowed" }, { status: 403 });
  }
  return resolve(event);
};
