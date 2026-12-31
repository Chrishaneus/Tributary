import { json } from "@sveltejs/kit";
import { APP_PASSWORD, MCP_TOKEN } from "$app/env/private";
import { mayChangeServers, readServerSettings, saveServer } from "#lib/server/mcp/config-file.ts";
import { configPath } from "#lib/server/mcp/config.ts";
import { isSignedIn } from "#lib/server/mcp/oauth.ts";
import { failed, refused } from "#lib/server/mcp/settings-responses.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

/**
 * The settings page's view of the MCP servers file: the servers (key-like values hidden), where the
 * file is, whether this request may change it, and whether this app serves /mcp. A broken file is
 * reported, not thrown.
 */
export const GET: RequestHandler = async ({ request }) => {
  const about = {
    file: configPath(),
    canEdit: mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD)),
    serving: Boolean(MCP_TOKEN),
  };
  try {
    const servers = await Promise.all(
      (await readServerSettings()).map(async (server) =>
        server.type === "http" ? { ...server, signedIn: await isSignedIn(server.name, server) } : server,
      ),
    );
    return json({
      ...about,
      servers,
    });
  } catch (error) {
    return json({
      ...about,
      servers: [],
      error: hideSecrets((error as Error).message),
    });
  }
};

/** Adds a server. */
export const POST: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  try {
    return json(await saveServer(await request.json().catch(() => null)), { status: 201 });
  } catch (error) {
    return failed(error);
  }
};
