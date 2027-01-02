import { errorJson } from "#lib/server/http/error-response.ts";
import { listModelsFor } from "#lib/server/providers/models.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import type { RequestHandler } from "./$types";
import { json } from "@sveltejs/kit";

/** The models of a provider (?provider=<id>), or of the default provider. */
export const GET: RequestHandler = async ({ url }) => {
  try {
    return json(await listModelsFor(await resolveProvider(url.searchParams.get("provider") ?? "")));
  } catch (error) {
    return errorJson(error, 400);
  }
};
