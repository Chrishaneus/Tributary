import { json } from "@sveltejs/kit";
import { listPrompts } from "#lib/server/mcp/client.ts";
import { networkPolicy } from "#lib/server/security";
import { errorJson } from "#lib/server/http/error-response.ts";
import type { RequestHandler } from "./$types";

/** One MCP server's prompts (none when it doesn't offer prompts). */
export const GET: RequestHandler = async ({ params }) => {
  try {
    return json(await listPrompts(params.server, networkPolicy()));
  } catch (error) {
    return errorJson(error, 502);
  }
};
