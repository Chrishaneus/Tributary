import { readJson } from "#lib/server/http/request-body.ts";
import { disconnect } from "#lib/server/mcp/client.ts";
import {
  mayChangeServers,
  removeServer,
  saveServer,
} from "#lib/server/mcp/config-file.ts";
import { moveSignIn } from "#lib/server/mcp/oauth.ts";
import { failed, refused } from "#lib/server/mcp/settings-responses.ts";
import { APP_PASSWORD } from "$app/env/private";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** Changes a server, possibly renaming it (the new name is in the body). */
export const PUT: RequestHandler = async ({
  params,
  request,
}) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await readJson<unknown>(request);
  try {
    const saved = await saveServer(body, params.name);
    if (saved.name !== params.name) {
      await moveSignIn(params.name, saved.name);
      await disconnect(params.name);
    }

    return json(saved);
  } catch (error) {
    return failed(error);
  }
};

/** Removes a server, and stops it if it's running. */
export const DELETE: RequestHandler = async ({
  params,
  request,
}) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  try {
    await removeServer(params.name);
    await moveSignIn(params.name, undefined);
    await disconnect(params.name);
    return new Response(null, { status: 204 });
  } catch (error) {
    return failed(error);
  }
};
