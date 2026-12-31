import { json } from "@sveltejs/kit";
import { disconnect, listTools } from "#lib/server/mcp/client.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

/**
 * Connects to a saved server afresh and lists its tools, to check its settings. Like listing tools in the
 * MCP tool node, this starts a local server, but only one from the servers file.
 */
export const POST: RequestHandler = async ({ params }) => {
  await disconnect(params.name);
  try {
    const tools = await listTools(params.name, networkPolicy());
    return json({ tools: tools.map(({ name, description }) => ({ name, description })) });
  } catch (error) {
    return json({ message: hideSecrets((error as Error).message) }, { status: 502 });
  }
};
