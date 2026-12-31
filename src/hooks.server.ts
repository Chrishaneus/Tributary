import { json, redirect } from "@sveltejs/kit";
import type { Handle, ServerInit } from "@sveltejs/kit/hooks";
import { building } from "$app/env";
import { APP_PASSWORD, NO_SCHEDULES } from "$app/env/private";
import { isValidSession, SESSION_COOKIE } from "#lib/server/security/auth.ts";
import { startScheduler } from "#lib/server/scheduler.ts";
import { ensureEnvLoaded } from "#lib/server/security/secrets.ts";
import { closeOnShutdown } from "#lib/server/shutdown.ts";

/**
 * When the server starts: loads .env into the environment first (in `npm run dev` nothing else does, and
 * the folders and files settings, such as WORKFLOWS_DIR, are read from it), then starts scheduled
 * workflows (not while building, nor with NO_SCHEDULES). What they and other runs open is closed when the
 * server stops.
 */
export const init: ServerInit = async () => {
  ensureEnvLoaded();
  if (building) {
    return;
  }

  closeOnShutdown();
  if (!NO_SCHEDULES) {
    await startScheduler();
  }
};

/**
 * Paths that work without signing in: the sign-in page itself, webhooks and the MCP endpoint (they
 * carry tokens instead), and the returns from an MCP server's or a social network's OAuth sign-in (they
 * carry a one-time state).
 */
const isPublic = (path: string) =>
  path === "/login" ||
  path.startsWith("/api/hooks/") ||
  path === "/mcp" ||
  path === "/api/mcp-oauth/callback" ||
  path === "/api/accounts/callback";

export const handle: Handle = async ({
  event,
  resolve,
}) => {
  const path = event.url.pathname;

  // Sign-in, when APP_PASSWORD is set.
  if (
    APP_PASSWORD &&
    !isPublic(path) &&
    !isValidSession(APP_PASSWORD, event.cookies.get(SESSION_COOKIE))
  ) {
    if (path.startsWith("/api/")) {
      return json({ message: "Sign in first." }, { status: 401 });
    }

    redirect(303, `/login?next=${encodeURIComponent(path + event.url.search)}`);
  }

  // Rejects API calls that change data when they come from another site. Browsers attach an Origin
  // header to these requests; same-origin calls from this app pass. Webhook calls are exempt: they come
  // from other systems by design and carry a secret token instead.
  const origin = event.request.headers.get("origin");
  if (
    path.startsWith("/api/") &&
    !path.startsWith("/api/hooks/") &&
    event.request.method !== "GET" &&
    origin !== null &&
    origin !== event.url.origin
  ) {
    return json({ message: "Cross-site requests are not allowed" }, { status: 403 });
  }

  return resolve(event);
};
