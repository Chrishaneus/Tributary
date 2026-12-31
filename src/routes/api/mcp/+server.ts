import { json } from "@sveltejs/kit";
import { MCP_TOKEN } from "$app/env/private";
import { listServers } from "#lib/server/mcp/client.ts";
import { configPath } from "#lib/server/mcp/config.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

/**
 * The MCP servers in the MCP servers file, where that file is, and whether this app serves /mcp
 * (MCP_TOKEN is set; the token itself never leaves the server). A broken file is reported, not thrown.
 */
export const GET: RequestHandler = async () => {
  try {
    return json({
      file: configPath(),
      servers: await listServers(),
      serving: Boolean(MCP_TOKEN),
    });
  } catch (error) {
    return json({
      file: configPath(),
      servers: [],
      serving: Boolean(MCP_TOKEN),
      error: hideSecrets((error as Error).message),
    });
  }
};
