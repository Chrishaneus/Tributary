import { errorJson, safeMessage } from "#lib/server/http/error-response.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { refused } from "#lib/server/repositories/responses.ts";
import {
  readRepositories,
  RepositoriesConfigError,
  repositoriesPath,
  writeRepositories,
} from "#lib/server/repositories/store.ts";
import { APP_PASSWORD } from "$app/env/private";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** The repositories set up. A broken file is reported, not thrown. */
export const GET: RequestHandler = async ({ request }) => {
  const about = {
    file: repositoriesPath(),
    canEdit: mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD)),
  };
  try {
    return json({
      ...about,
      repositories: await readRepositories(),
    });
  } catch (error) {
    return json({
      ...about,
      repositories: [],
      error: safeMessage(error),
    });
  }
};

/** Replaces the repositories set up: { repositories }. */
export const PUT: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await readJson<unknown>(request);
  try {
    return json({ repositories: await writeRepositories(body) });
  } catch (error) {
    return errorJson(error, error instanceof RepositoriesConfigError ? 400 : 500);
  }
};
