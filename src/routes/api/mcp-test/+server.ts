import { errorJson } from "#lib/server/http/error-response.ts";
import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { probeServer } from "#lib/server/mcp/client.ts";
import { draftServer } from "#lib/server/mcp/config-file.ts";
import { McpConfigError } from "#lib/server/mcp/config.ts";
import { refused } from "#lib/server/mcp/settings-responses.ts";
import { networkPolicy } from "#lib/server/security";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/**
 * Tests a server's settings before they're saved: connects, lists the tools, disconnects. The body is
 * { server, previousName? }; hidden values come from the saved server previousName. Settings with a
 * command run it, so this needs the same rights as saving.
 */
export const POST: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  const body = await readJson<{
    server?: { name: string };
    previousName?: unknown;
  } | null>(event.request);
  try {
    const server = await draftServer(
      body?.server,
      typeof body?.previousName === "string" ? body.previousName : undefined,
    );
    const tools = await probeServer(body?.server?.name ?? "", server, networkPolicy());

    return json({ tools: tools.map(({ name, description }) => ({ name, description })) });
  } catch (error) {
    const status = error instanceof McpConfigError ? 400 : 502;
    return errorJson(error, status);
  }
};
