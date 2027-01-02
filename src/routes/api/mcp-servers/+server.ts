import { safeMessage } from "#lib/server/http/error-response.ts";
import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { readServerSettings, saveServer } from "#lib/server/mcp/config-file.ts";
import { configPath } from "#lib/server/mcp/config.ts";
import { isSignedIn } from "#lib/server/mcp/oauth.ts";
import { failed, refused } from "#lib/server/mcp/settings-responses.ts";
import { mcpToken } from "#lib/server/security";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/**
 * The settings page's view of the MCP servers file: the servers (key-like values hidden), where the
 * file is, whether this request may change it, and whether this app serves /mcp. A broken file is
 * reported, not thrown.
 */
export const GET: RequestHandler = async (event) => {
  const about = {
    file: configPath(),
    canEdit: mayChangeSettings(event),
    serving: Boolean(mcpToken()),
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
      error: safeMessage(error),
    });
  }
};

/** Adds a server. */
export const POST: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  const body = await readJson<unknown>(event.request);
  try {
    return json(await saveServer(body), { status: 201 });
  } catch (error) {
    return failed(error);
  }
};
