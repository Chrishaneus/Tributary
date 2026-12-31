import { json } from "@sveltejs/kit";
import { listResources } from "#lib/server/mcp/client.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

/** One MCP server's resources and resource templates (none when it doesn't offer resources). */
export const GET: RequestHandler = async ({ params }) => {
  try {
    return json(await listResources(params.server, networkPolicy()));
  } catch (error) {
    return json({ message: hideSecrets((error as Error).message) }, { status: 502 });
  }
};
