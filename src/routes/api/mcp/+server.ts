import { safeMessage } from "#lib/server/http/error-response.ts";
import { listServers } from "#lib/server/mcp/client.ts";
import { configPath } from "#lib/server/mcp/config.ts";
import { mcpToken } from "#lib/server/security";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/**
 * The MCP servers in the MCP servers file, where that file is, and whether this app serves /mcp
 * (MCP_TOKEN is set; the token itself never leaves the server). A broken file is reported, not thrown.
 */
export const GET: RequestHandler = async () => {
  try {
    return json({
      file: configPath(),
      servers: await listServers(),
      serving: Boolean(mcpToken()),
    });
  } catch (error) {
    return json({
      file: configPath(),
      servers: [],
      serving: Boolean(mcpToken()),
      error: safeMessage(error),
    });
  }
};
