import { MOCK_CLAUDE } from "$app/env/private";
import { getClient } from "#lib/server/claude/client.ts";
import { signIn } from "#lib/server/claude/sign-in.ts";
import type Anthropic from "@anthropic-ai/sdk";
import { BUILTIN_MODELS } from "#lib/common/constants/models.ts";
import type { ModelList, ModelOption, Effort } from "#lib/common/types.ts";

const EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

/** A model from the Models API, with what the node settings need to know about it. */
export function toOption(model: Anthropic.ModelInfo): ModelOption {
  const caps = model.capabilities;
  return {
    id: model.id,
    label: model.display_name,
    ...(model.line ? { line: model.line } : {}),
    ...(model.max_tokens ? { maxTokens: model.max_tokens } : {}),
    ...(caps
      ? {
          efforts: caps.effort.supported ? EFFORTS.filter((effort) => caps.effort[effort]?.supported) : [],
          thinking: caps.thinking.supported,
          webTools: caps.server_tools.supported && caps.server_tools.web_search.supported,
        }
      : {}),
    ...(model.lifecycle === "deprecated"
      ? { deprecated: model.retires_at ? { retiresAt: model.retires_at } : {} }
      : {}),
  };
}

const MODEL_LIST_MAX_AGE_MS = 60 * 60 * 1000;
let modelCache:
  | {
      list: ModelList;
      at: number;
    }
  | undefined;

/**
 * Models this account can use, from the Models API, cached for an hour. Falls back to the built-in
 * list when there are no credentials, in mock mode, with the Claude Code login (the Models API needs
 * API credentials), or when the API can't be reached.
 */
export async function listModels(): Promise<ModelList> {
  if (MOCK_CLAUDE || signIn() === "claude-login") {
    return { models: BUILTIN_MODELS, source: "builtin" };
  }

  if (modelCache && Date.now() - modelCache.at < MODEL_LIST_MAX_AGE_MS) {
    return modelCache.list;
  }

  try {
    const models: ModelOption[] = [];
    // Deprecated models still answer, so they're listed, marked; retired ones aren't.
    for await (const model of getClient().models.list()) {
      if (model.lifecycle !== "retired") {
        models.push(toOption(model));
      }
    }

    if (models.length === 0) {
      return { models: BUILTIN_MODELS, source: "builtin" };
    }

    modelCache = { list: { models, source: "api" }, at: Date.now() };
    return modelCache.list;
  } catch {
    return { models: BUILTIN_MODELS, source: "builtin" };
  }
}
