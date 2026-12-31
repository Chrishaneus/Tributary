import { disconnect, policedFetch } from "#lib/server/mcp/client.ts";
import { finishSignIn } from "#lib/server/mcp/oauth.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import type { RequestHandler } from "./$types";

const escape = (text: string) =>
  text.replace(
    /[&<>"']/g,
    (character) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character]!,
  );

function page(
  title: string,
  text: string,
  status = 200,
) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escape(title)} · Tributary</title>
<style>body{font:15px system-ui,sans-serif;background:#080808;color:#e8e8e8;display:grid;place-items:center;min-height:90vh}
main{max-width:520px;padding:24px;border:1px solid #262626;border-radius:12px;background:#0f0f0f}</style></head>
<body><main><h1>${escape(title)}</h1><p>${escape(text)}</p></main></body></html>`;
  return new Response(html, {
    status,
    headers: { "content-type": "text/html; charset=utf-8" },
  });
}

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
    return page("Not signed in", `The server said: ${error}${about ? ` (${about})` : ""}.`, 400);
  }

  if (!state || !code) {
    return page("Not signed in", "This address is missing the sign-in's code or state.", 400);
  }

  try {
    const name = await finishSignIn(state, code, policedFetch(networkPolicy()));

    await disconnect(name);
    return page("Signed in", `Tributary is signed in to the MCP server "${name}". You can close this page.`);
  } catch (error) {
    return page("Not signed in", (error as Error).message, 400);
  }
};
