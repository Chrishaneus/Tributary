import { json } from "@sveltejs/kit";
import { listTools } from "#lib/server/mcp/client.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

/** One MCP server's tools. Connecting starts a local server, so this only runs servers from the servers file. */
export const GET: RequestHandler = async ({ params }) => {
  try {
    const tools = await listTools(params.server, networkPolicy());
    return json(tools.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })));
  } catch (error) {
    return json({ message: hideSecrets((error as Error).message) }, { status: 502 });
  }
};
