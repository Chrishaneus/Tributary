import { startScheduler } from "#lib/server/engine/scheduler.ts";
import { startMessageTriggers } from "#lib/server/messages/message-triggers.ts";
import { startCleaningUp } from "#lib/server/repositories/clean-up.ts";
import {
  ensureEnvLoaded,
  isOwnHost,
  isValidSession,
  reloadSavedValues,
  SESSION_COOKIE,
} from "#lib/server/security";
import { closeOnShutdown } from "#lib/server/shutdown.ts";
import { markInterruptedRuns } from "#lib/server/storage/interrupted-runs.ts";
import { building } from "$app/env";
import { APP_PASSWORD, NO_SCHEDULES } from "$app/env/private";
import { json, redirect } from "@sveltejs/kit";
import type { Handle, ServerInit } from "@sveltejs/kit/hooks";

/** Marks the runs a crash cut off, once for each process: reloading the development server doesn't end its runs. */
function noteInterruptedRuns() {
  const started = globalThis as { __interruptedRunsNoted?: boolean };
  if (started.__interruptedRunsNoted) {
    return;
  }

  started.__interruptedRunsNoted = true;

  try {
    markInterruptedRuns();
  } catch (error) {
    console.error("Couldn't check the run history for runs that were cut off:", error);
  }
}

/**
 * When the server starts: loads .env into the environment first (in `npm run dev` nothing else does, and
 * the folders and files settings, such as WORKFLOWS_DIR, are read from it), then starts schedules,
 * message triggers and the daily clean-up of old worktrees (not while building, nor with NO_SCHEDULES). What they and other runs open is closed when the
 * server stops.
 */
export const init: ServerInit = async () => {
  ensureEnvLoaded();
  if (building) {
    return;
  }

  closeOnShutdown();
  noteInterruptedRuns();
  if (!NO_SCHEDULES) {
    await startScheduler();
    await startMessageTriggers();
    startCleaningUp();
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

/**
 * The path that SvelteKit picks the route by: it decodes the address first, so `/%61pi/settings` is `/api/settings`.
 * An address that can't be decoded stays as it is, and SvelteKit refuses it.
 */
function routePath({ pathname }: URL): string {
  try {
    return decodeURI(pathname);
  } catch {
    return pathname;
  }
}

/** Sent with every answer, next to the Content Security Policy that SvelteKit adds to pages. */
const SECURITY_HEADERS = {
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  // Addresses can name workflows and sign-in codes; other sites don't get them.
  "referrer-policy": "same-origin",
};

export const handle: Handle = async ({
  event,
  resolve,
}) => {
  const path = routePath(event.url);

  reloadSavedValues();

  // Without a password, anyone who gets a request in can use the app, so it only answers at its own address:
  // another website can point its hostname at this machine. A session cookie rules that out by itself.
  if (
    !APP_PASSWORD &&
    !isPublic(path) &&
    !isOwnHost(event.request.headers.get("host"), process.env.ORIGIN)
  ) {
    return new Response(
      "Tributary doesn't answer at this address without a password. Set APP_PASSWORD, or set ORIGIN to this address.",
      { status: 403 },
    );
  }

  // Sign-in, when APP_PASSWORD is set.
  if (
    APP_PASSWORD &&
    !isPublic(path) &&
    !isValidSession(APP_PASSWORD, event.cookies.get(SESSION_COOKIE))
  ) {
    if (path.startsWith("/api/")) {
      return json({ message: "Sign in first." }, { status: 401 });
    }

    redirect(303, `/login?next=${encodeURIComponent(event.url.pathname + event.url.search)}`);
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

  const response = await resolve(event);
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    response.headers.set(name, value);
  }

  return response;
};
