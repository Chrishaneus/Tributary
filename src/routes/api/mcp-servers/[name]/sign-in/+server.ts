import { safeMessage } from "#lib/server/http/error-response.ts";
import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { disconnect, policedFetch } from "#lib/server/mcp/client.ts";
import { loadServers } from "#lib/server/mcp/config.ts";
import { signOut, startSignIn } from "#lib/server/mcp/oauth.ts";
import { refused } from "#lib/server/mcp/settings-responses.ts";
import { networkPolicy } from "#lib/server/security";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/**
 * Starts an OAuth sign-in to a remote server: answers with the address of its sign-in page, which comes
 * back to /api/mcp-oauth/callback, or with signedIn when the stored tokens still work.
 */
export const POST: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  const server = (await loadServers())[event.params.name];
  if (server?.type !== "http") {
    return json({ message: `There's no remote MCP server called "${event.params.name}".` }, { status: 404 });
  }

  try {
    const { authorizationUrl } = await startSignIn({
      name: event.params.name,
      server,
      redirectUrl: `${event.url.origin}/api/mcp-oauth/callback`,
      fetchFn: policedFetch(networkPolicy()),
    });
    if (!authorizationUrl) {
      await disconnect(event.params.name);
    }

    return json(authorizationUrl ? { authorizationUrl } : { signedIn: true });
  } catch (error) {
    return json(
      { message: `Couldn't start signing in to "${event.params.name}": ${safeMessage(error)}` },
      { status: 502 },
    );
  }
};

/** Forgets the server's sign-in. */
export const DELETE: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  await signOut(event.params.name);
  await disconnect(event.params.name);
  return new Response(null, { status: 204 });
};
