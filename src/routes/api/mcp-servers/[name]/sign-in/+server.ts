import { json } from "@sveltejs/kit";
import { APP_PASSWORD } from "$app/env/private";
import { disconnect, policedFetch } from "#lib/server/mcp/client.ts";
import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { loadServers } from "#lib/server/mcp/config.ts";
import { signOut, startSignIn } from "#lib/server/mcp/oauth.ts";
import { refused } from "#lib/server/mcp/settings-responses.ts";
import { networkPolicy } from "#lib/server/security";
import { safeMessage } from "#lib/server/http/error-response.ts";
import type { RequestHandler } from "./$types";

/**
 * Starts an OAuth sign-in to a remote server: answers with the address of its sign-in page, which comes
 * back to /api/mcp-oauth/callback, or with signedIn when the stored tokens still work.
 */
export const POST: RequestHandler = async ({
  params,
  request,
  url,
}) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const server = (await loadServers())[params.name];
  if (server?.type !== "http") {
    return json({ message: `There's no remote MCP server called "${params.name}".` }, { status: 404 });
  }

  try {
    const { authorizationUrl } = await startSignIn({
      name: params.name,
      server,
      redirectUrl: `${url.origin}/api/mcp-oauth/callback`,
      fetchFn: policedFetch(networkPolicy()),
    });
    if (!authorizationUrl) {
      await disconnect(params.name);
    }

    return json(authorizationUrl ? { authorizationUrl } : { signedIn: true });
  } catch (error) {
    return json({ message: `Couldn't start signing in to "${params.name}": ${safeMessage(error)}` }, { status: 502 });
  }
};

/** Forgets the server's sign-in. */
export const DELETE: RequestHandler = async ({
  params,
  request,
}) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  await signOut(params.name);
  await disconnect(params.name);
  return new Response(null, { status: 204 });
};
