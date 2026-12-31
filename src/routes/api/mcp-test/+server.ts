import { json } from "@sveltejs/kit";
import { APP_PASSWORD } from "$app/env/private";
import { probeServer } from "#lib/server/mcp/client.ts";
import { draftServer, mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { McpConfigError } from "#lib/server/mcp/config.ts";
import { refused } from "#lib/server/mcp/settings-responses.ts";
import { networkPolicy } from "#lib/server/security/network-policy.ts";
import type { RequestHandler } from "./$types";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";

/**
 * Tests a server's settings before they're saved: connects, lists the tools, disconnects. The body is
 * { server, previousName? }; hidden values come from the saved server previousName. Settings with a
 * command run it, so this needs the same rights as saving.
 */
export const POST: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await request.json().catch(() => null);
  try {
    const server = await draftServer(
      body?.server,
      typeof body?.previousName === "string" ? body.previousName : undefined,
    );
    const tools = await probeServer(body.server.name, server, networkPolicy());

    return json({ tools: tools.map(({ name, description }) => ({ name, description })) });
  } catch (error) {
    const status = error instanceof McpConfigError ? 400 : 502;
    return json({ message: hideSecrets((error as Error).message) }, { status });
  }
};
