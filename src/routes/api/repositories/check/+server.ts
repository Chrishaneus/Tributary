import { repositoryProblems } from "#lib/common/repositories/checks.ts";
import { errorJson } from "#lib/server/http/error-response.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { checkRepository } from "#lib/server/repositories/check.ts";
import { refused } from "#lib/server/repositories/responses.ts";
import { cleanRepository } from "#lib/server/repositories/store.ts";
import { APP_PASSWORD } from "$app/env/private";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** Tries a repository's settings, saved or not: { repository }. It reads any folder and uses any secret, hence the rights. */
export const POST: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await readJson<{ repository?: unknown } | null>(request);
  const repository = cleanRepository(body?.repository);
  const [problem] = repositoryProblems(
    {
      ...repository,
      name: repository.name || "new",
    },
    [],
  );
  if (problem) {
    return json({ message: problem }, { status: 400 });
  }

  try {
    return json(await checkRepository(repository, request.signal));
  } catch (error) {
    return errorJson(error, 502);
  }
};
