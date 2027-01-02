import { errorJson, safeMessage } from "#lib/server/http/error-response.ts";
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

  try {
    return json({ repositories: await writeRepositories(await request.json().catch(() => null)) });
  } catch (error) {
    return errorJson(error, error instanceof RepositoriesConfigError ? 400 : 500);
  }
};
