import { DEFAULT_CLAUDE_MODEL } from "$app/env/private";
import type { RunContext } from "#lib/server/engine/types.ts";
import { resolveModel } from "#lib/common/models.ts";

/** The model a Claude, Classify or Agent node runs with: its own, its workflow's default, or the server's. */
export function nodeModel(model: string, ctx: RunContext): string {
  return resolveModel(model, ctx.workflow.defaultModel, DEFAULT_CLAUDE_MODEL);
}
