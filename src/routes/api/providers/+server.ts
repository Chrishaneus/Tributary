import { errorJson } from "#lib/server/http/error-response.ts";
import { mayChangeSettings } from "#lib/server/http/may-change-settings.ts";
import { readJson } from "#lib/server/http/request-body.ts";
import { forgetModelLists } from "#lib/server/providers/models.ts";
import { providerSummaries } from "#lib/server/providers/resolve.ts";
import { refused } from "#lib/server/providers/responses.ts";
import { ProvidersConfigError, writeProviders } from "#lib/server/providers/store.ts";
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
export const PUT: RequestHandler = async (event) => {
  if (!mayChangeSettings(event)) {
    return refused();
  }

  const body = await readJson<unknown>(event.request);
  try {
    await writeProviders(body);
    forgetModelLists();
    return json(await providerSummaries());
  } catch (error) {
    return errorJson(error, error instanceof ProvidersConfigError ? 400 : 500);
  }
};
