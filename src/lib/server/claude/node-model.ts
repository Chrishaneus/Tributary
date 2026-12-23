import { DEFAULT_CLAUDE_MODEL } from "$app/env/private";
import { listModels } from "#lib/server/claude/models.ts";
import { renderTemplate, type ItemVars } from "#lib/server/engine/template.ts";
import type { RunContext } from "#lib/server/engine/types.ts";
import { resolveModel } from "#lib/common/models.ts";

/** A model id as Anthropic writes them; used when only the built-in model list is known. */
const MODEL_ID = /^claude-[a-z0-9][a-z0-9.-]*$/;

/**
 * Fills `{{input.<field>}}` and `{{node.<id>.<field>}}` with a field of a JSON input or output (dots
 * for nested fields), then the usual placeholders.
 */
export function renderWithFields(template: string, input: string, outputs: Map<string, string>, vars?: ItemVars) {
  const withFields = template.replace(
    /\{\{\s*(input|node\.[\w-]+)\.([\w.-]+)\s*\}\}/g,
    (_match, source: string, path: string) => {
      const text = source === "input" ? input : (outputs.get(source.slice("node.".length)) ?? "");
      let value: unknown;
      try {
        value = JSON.parse(text);
      } catch {
        return "";
      }
      for (const key of path.split(".")) {
        value = value && typeof value === "object" ? (value as Record<string, unknown>)[key] : undefined;
      }
      if (value === undefined || value === null) return "";
      return typeof value === "string" ? value : JSON.stringify(value);
    },
  );
  return renderTemplate(withFields, input, outputs, vars);
}

/**
 * The model a Claude, Classify or Agent node runs with: its own, its workflow's default, or the server's.
 * A model given by a placeholder, such as `{{input.model}}` from a webhook or MCP caller, is filled in
 * and must be one the account can use.
 */
export async function nodeModel(model: string, ctx: RunContext, input = "", vars?: ItemVars): Promise<string> {
  if (!model.includes("{{")) return resolveModel(model, ctx.workflow.defaultModel, DEFAULT_CLAUDE_MODEL);
  const filled = renderWithFields(model, input, ctx.outputs, vars).trim();
  // An empty field falls back to the defaults, like an empty model.
  if (!filled) return resolveModel("", ctx.workflow.defaultModel, DEFAULT_CLAUDE_MODEL);
  const shown = JSON.stringify(filled.slice(0, 80));
  const list = await listModels();
  if (list.source === "api" ? !list.models.some((m) => m.id === filled) : !MODEL_ID.test(filled)) {
    throw new Error(
      `The model ${shown} (from ${model.trim()}) isn't one this account can use. Use a model id such as ${list.models[0]?.id ?? DEFAULT_CLAUDE_MODEL}.`,
    );
  }
  return filled;
}
