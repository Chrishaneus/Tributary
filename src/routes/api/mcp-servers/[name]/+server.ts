import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { disconnect } from "#lib/server/mcp/client.ts";
import { removeServer, saveServer } from "#lib/server/mcp/config-file.ts";
import { moveSignIn } from "#lib/server/mcp/oauth.ts";
import { failed, refused } from "#lib/server/mcp/settings-responses.ts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** Changes a server, possibly renaming it (the new name is in the body). */
export const PUT: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  const body = await readJson<unknown>(event.request);
  try {
    const saved = await saveServer(body, event.params.name);
    if (saved.name !== event.params.name) {
      await moveSignIn(event.params.name, saved.name);
      await disconnect(event.params.name);
    }

    return json(saved);
  } catch (error) {
    return failed(error);
  }
};

/** Removes a server, and stops it if it's running. */
export const DELETE: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  try {
    await removeServer(event.params.name);
    await moveSignIn(event.params.name, undefined);
    await disconnect(event.params.name);
    return new Response(null, { status: 204 });
  } catch (error) {
    return failed(error);
  }
};
