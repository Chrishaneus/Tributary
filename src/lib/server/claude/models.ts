import { MOCK_CLAUDE } from "$app/env/private";
import { getClient } from "#lib/server/claude/client.ts";
import { signIn } from "#lib/server/claude/sign-in.ts";
import { BUILTIN_MODELS, type ModelList } from "#lib/common/models.ts";

const MODEL_LIST_TTL_MS = 60 * 60 * 1000;
let modelCache: { list: ModelList; at: number } | undefined;

/**
 * Models this account can use, from the Models API, cached for an hour. Falls back to the built-in
 * list when there are no credentials, in mock mode, with the Claude Code login (the Models API needs
 * API credentials), or when the API can't be reached.
 */
export async function listModels(): Promise<ModelList> {
  if (MOCK_CLAUDE || signIn() === "claude-login") return { models: BUILTIN_MODELS, source: "builtin" };
  if (modelCache && Date.now() - modelCache.at < MODEL_LIST_TTL_MS) return modelCache.list;
  try {
    const models = [];
    for await (const model of getClient().models.list()) {
      if (model.lifecycle === "active") models.push({ id: model.id, label: model.display_name });
    }
    if (models.length === 0) return { models: BUILTIN_MODELS, source: "builtin" };
    modelCache = { list: { models, source: "api" }, at: Date.now() };
    return modelCache.list;
  } catch {
    return { models: BUILTIN_MODELS, source: "builtin" };
  }
}
