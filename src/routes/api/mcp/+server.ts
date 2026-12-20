import { json } from "@sveltejs/kit";
import { listServers } from "#lib/server/mcp/client.ts";
import { configPath } from "#lib/server/mcp/config.ts";
import type { RequestHandler } from "./$types";

/** The MCP servers in the MCP servers file, and where that file is. A broken file is reported, not thrown. */
export const GET: RequestHandler = async () => {
  try {
    return json({ file: configPath(), servers: await listServers() });
  } catch (err) {
    return json({ file: configPath(), servers: [], error: (err as Error).message });
  }
};
