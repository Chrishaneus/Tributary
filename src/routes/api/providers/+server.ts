import { errorJson } from "#lib/server/http/error-response.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { mayChangeServers } from "#lib/server/mcp/config-file.ts";
import { forgetModelLists } from "#lib/server/providers/models.ts";
import { providerSummaries } from "#lib/server/providers/resolve.ts";
import { refused } from "#lib/server/providers/responses.ts";
import { ProvidersConfigError, writeProviders } from "#lib/server/providers/store.ts";
import { APP_PASSWORD } from "$app/env/private";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

export const GET: RequestHandler = async () => {
  try {
    return json(await providerSummaries());
  } catch (error) {
    return errorJson(error, 500);
  }
};

/** Replaces the providers and the default: { default, providers }. */
export const PUT: RequestHandler = async ({ request }) => {
  if (!mayChangeServers(request.headers.get("host"), Boolean(APP_PASSWORD))) {
    return refused();
  }

  const body = await readJson<unknown>(request);
  try {
    await writeProviders(body);
    forgetModelLists();
    return json(await providerSummaries());
  } catch (error) {
    return errorJson(error, error instanceof ProvidersConfigError ? 400 : 500);
  }
};
