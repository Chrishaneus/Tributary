import { json } from "@sveltejs/kit";
import { APP_PASSWORD } from "$app/env/private";
import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { describeClaudeError } from "#lib/server/claude/errors.ts";
import { builtinProviders, cleanProvider } from "#lib/server/providers/store.ts";
import { testProvider } from "#lib/server/providers/test-provider.ts";
import { hideSecrets } from "#lib/server/security/hide-secrets.ts";
import { providerProblems } from "#lib/common/providers/validation.ts";
import { refused } from "#lib/server/providers/responses.ts";
import type { RequestHandler } from "./$types";

/** Tries a provider's settings, saved or not: { provider }. Unsaved settings can name any secret, hence the rights. */
export const POST: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await request.json().catch(() => null);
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
    return json({ message: hideSecrets(describeClaudeError(error)) }, { status: 502 });
  }
};
