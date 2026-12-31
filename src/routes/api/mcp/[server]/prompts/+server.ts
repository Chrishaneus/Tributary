import { json } from "@sveltejs/kit";
import { listPrompts } from "#lib/server/mcp/client.ts";
import { networkPolicy, hideSecrets } from "#lib/server/security";
import type { RequestHandler } from "./$types";

/** One MCP server's prompts (none when it doesn't offer prompts). */
export const GET: RequestHandler = async ({ params }) => {
  try {
    return json(await listPrompts(params.server, networkPolicy()));
  } catch (error) {
    return json({ message: hideSecrets((error as Error).message) }, { status: 502 });
  }
};
