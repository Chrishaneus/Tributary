import { json } from "@sveltejs/kit";
import { APP_PASSWORD } from "$app/env/private";
import { repositoryProblems } from "#lib/common/repositories/checks.ts";
import { errorJson } from "#lib/server/http/error-response.ts";
import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { checkRepository } from "#lib/server/repositories/check.ts";
import { refused } from "#lib/server/repositories/responses.ts";
import { cleanRepository } from "#lib/server/repositories/store.ts";
import type { RequestHandler } from "./$types";

/** Tries a repository's settings, saved or not: { repository }. It reads any folder and uses any secret, hence the rights. */
export const POST: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await request.json().catch(() => null);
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
