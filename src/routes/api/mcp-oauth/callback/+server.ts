import { safeMessage } from "#lib/server/http/error-response.ts";
import { signInPage } from "#lib/server/http/sign-in-page.ts";
import { disconnect, policedFetch } from "#lib/server/mcp/client.ts";
import { finishSignIn } from "#lib/server/mcp/oauth.ts";
import { networkPolicy } from "#lib/server/security";
import type { RequestHandler } from "./$types";

/**
 * Where an MCP server's sign-in page sends the browser back. Works without the app's own sign-in (the
 * desktop app opens it in the default browser): the one-time state ties it to a sign-in started from
 * the settings.
 */
export const GET: RequestHandler = async ({ url }) => {
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const error = url.searchParams.get("error");
  if (error) {
    const about = url.searchParams.get("error_description");
    return signInPage("Not signed in", `The server said: ${error}${about ? ` (${about})` : ""}.`, 400);
  }

  if (!state || !code) {
    return signInPage("Not signed in", "This address is missing the sign-in's code or state.", 400);
  }

  try {
    const name = await finishSignIn(state, code, policedFetch(networkPolicy()));

    await disconnect(name);
    return signInPage("Signed in", `Tributary is signed in to the MCP server "${name}". You can close this page.`);
  } catch (error) {
    return signInPage("Not signed in", safeMessage(error), 400);
  }
};
