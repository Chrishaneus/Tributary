import { json } from "@sveltejs/kit";
import { listEmbeddingModels } from "#lib/server/providers/models.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import { errorJson } from "#lib/server/http/error-response.ts";
import type { RequestHandler } from "./$types";

/** The embedding models a provider offers (?provider=<id>), for the Embeddings node. */
export const GET: RequestHandler = async ({ url }) => {
  try {
    return json({ models: await listEmbeddingModels(await resolveProvider(url.searchParams.get("provider") ?? "")) });
  } catch (error) {
    return errorJson(error, 400);
  }
};
