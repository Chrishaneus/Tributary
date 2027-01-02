// Responses the MCP servers settings routes share.
import { errorJson } from "#lib/server/http/error-response.ts";
import { McpConfigError } from "#lib/server/mcp/config.ts";
import { json } from "@sveltejs/kit";

/** The answer when this request may not change the servers file (see mayChangeSettings). */
export function refused() {
  return json(
    {
      message:
        "MCP servers can only be changed on the machine the app runs on, at a localhost address, or with APP_PASSWORD set: a server with a command runs a program on this machine.",
    },
    { status: 403 },
  );
}

/** A problem with what was sent or with the file is the user's to fix; anything else is the server's. */
export function failed(error: unknown) {
  const status = error instanceof McpConfigError ? 400 : 500;
  return errorJson(error, status);
}
