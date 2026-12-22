import { json } from "@sveltejs/kit";
import { listTools } from "#lib/server/mcp/client.ts";
import { netPolicy } from "#lib/server/security/network-policy.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

/** One MCP server's tools. Connecting starts a local server, so this only runs servers from the servers file. */
export const GET: RequestHandler = async ({ params }) => {
  try {
    const tools = await listTools(params.server, netPolicy());
    return json(tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })));
  } catch (err) {
    return json({ message: hideSecrets((err as Error).message) }, { status: 502 });
  }
};
