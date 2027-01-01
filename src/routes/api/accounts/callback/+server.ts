import { finishConnect } from "#lib/server/accounts";
import { networkPolicy } from "#lib/server/security";
import { safeMessage } from "#lib/server/http/error-response.ts";
import { signInPage } from "#lib/server/http/sign-in-page.ts";
import type { RequestHandler } from "./$types";

/**
 * Where a network's sign-in page sends the browser back. Works without the app's own sign-in (the desktop
 * app opens it in the default browser): the one-time state ties it to a connection started in Settings.
 */
export const GET: RequestHandler = async ({ url }) => {
  const state = url.searchParams.get("state") ?? "";
  const code = url.searchParams.get("code") ?? "";
  const error = url.searchParams.get("error");
  if (error) {
    const about = url.searchParams.get("error_description");
    return signInPage("Not connected", `The network said: ${error}${about ? ` (${about})` : ""}.`, 400);
  }

  if (!state || !code) {
    return signInPage("Not connected", "This address is missing the sign-in's code or state.", 400);
  }

  try {
    const { provider, name } = await finishConnect(state, code, networkPolicy());
    return signInPage("Connected", `Tributary is connected to ${provider} as ${name}. You can close this page.`);
  } catch (error) {
    return signInPage("Not connected", safeMessage(error), 400);
  }
};
