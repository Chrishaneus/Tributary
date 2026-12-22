import { json } from "@sveltejs/kit";
import { listPrompts } from "#lib/server/mcp/client.ts";
import { netPolicy } from "#lib/server/security/network-policy.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

/** One MCP server's prompts (none when it doesn't offer prompts). */
export const GET: RequestHandler = async ({ params }) => {
  try {
    return json(await listPrompts(params.server, netPolicy()));
  } catch (err) {
    return json({ message: hideSecrets((err as Error).message) }, { status: 502 });
  }
};
