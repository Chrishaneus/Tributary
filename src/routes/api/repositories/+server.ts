import { errorJson, safeMessage } from "#lib/server/http/error-response.ts";
import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { refused } from "#lib/server/repositories/responses.ts";
import {
  readRepositories,
  RepositoriesConfigError,
  repositoriesPath,
  writeRepositories,
} from "#lib/server/repositories/store.ts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** The repositories set up. A broken file is reported, not thrown. */
export const GET: RequestHandler = async (event) => {
  const about = {
    file: repositoriesPath(),
    canEdit: mayChangeSettings(event),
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
export const PUT: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  const body = await readJson<unknown>(event.request);
  try {
    return json({ repositories: await writeRepositories(body) });
  } catch (error) {
    return errorJson(error, error instanceof RepositoriesConfigError ? 400 : 500);
  }
};
