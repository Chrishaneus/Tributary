import { json } from "@sveltejs/kit";
import { APP_PASSWORD } from "$app/env/private";
import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { forgetModelLists } from "#lib/server/providers/models.ts";
import { providerSummaries } from "#lib/server/providers/resolve.ts";
import { refused } from "#lib/server/providers/responses.ts";
import { ProvidersConfigError, writeProviders } from "#lib/server/providers/store.ts";
import type { RequestHandler } from "./$types";

export const GET: RequestHandler = async () => {
  try {
    return json(await providerSummaries());
  } catch (error) {
    return json({ message: (error as Error).message }, { status: 500 });
  }
};

/** Replaces the providers and the default: { default, providers }. */
export const PUT: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await request.json().catch(() => null);
  try {
    await writeProviders(body);
    forgetModelLists();
    return json(await providerSummaries());
  } catch (error) {
    return json({ message: (error as Error).message }, { status: error instanceof ProvidersConfigError ? 400 : 500 });
  }
};
