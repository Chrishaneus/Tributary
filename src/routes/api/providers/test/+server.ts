import { providerProblems } from "#lib/common/providers";
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { errorJson } from "#lib/server/http/error-response.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { refused } from "#lib/server/providers/responses.ts";
import { builtinProviders, cleanProvider } from "#lib/server/providers/store.ts";
import { testProvider } from "#lib/server/providers/test-provider.ts";
import { APP_PASSWORD } from "$app/env/private";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** Tries a provider's settings, saved or not: { provider }. Unsaved settings can name any secret, hence the rights. */
export const POST: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await readJson<{ provider?: { id?: unknown } } | null>(request);
  const builtin = builtinProviders().find((provider) => provider.id === body?.provider?.id);
  const provider = builtin ?? cleanProvider(body?.provider);
  const problems = builtin
    ? []
    : providerProblems({
        ...provider,
        id: provider.id || "test",
      });
  if (problems.length) {
    return json({ message: problems[0] }, { status: 400 });
  }

  try {
    return json({ message: await testProvider(provider) });
  } catch (error) {
    return errorJson(describeClaudeError(error), 502);
  }
};
