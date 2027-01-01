import { json } from "@sveltejs/kit";
import { listResources } from "#lib/server/mcp/client.ts";
import { networkPolicy } from "#lib/server/security";
import { errorJson } from "#lib/server/http/error-response.ts";
import type { RequestHandler } from "./$types";

/** One MCP server's resources and resource templates (none when it doesn't offer resources). */
export const GET: RequestHandler = async ({ params }) => {
  try {
    return json(await listResources(params.server, networkPolicy()));
  } catch (error) {
    return errorJson(error, 502);
  }
};
