import { DEFAULT_CLAUDE_MODEL } from "$app/env/private";
import { listModelsFor } from "#lib/server/providers/models.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import { isClaudeKind } from "#lib/common/providers/catalog.ts";
import { renderTemplate, type ItemVariables } from "#lib/server/engine/template.ts";
import type { RunContext } from "#lib/server/engine/types.ts";
import { resolveModel } from "#lib/common/models.ts";

/** A model id as Anthropic writes them; used when only the built-in model list is known. */
const MODEL_ID = /^claude-[a-z0-9][a-z0-9.-]*$/;

/**
 * Fills `{{input.<field>}}` and `{{node.<id>.<field>}}` with a field of a JSON input or output (dots
 * for nested fields), then the usual placeholders.
 */
export function renderWithFields({
  template,
  input,
  outputs,
  variables,
}: {
  template: string;
  input: string;
  outputs: Map<string, string>;
  variables?: ItemVariables;
}) {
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

      if (value === undefined || value === null) {
        return "";
      }

      return typeof value === "string" ? value : JSON.stringify(value);
    },
  );
  return renderTemplate({
    template: withFields,
    input,
    outputs,
    variables,
  });
}

/**
 * The model a Claude, Classify or Agent node runs with: its own, its workflow's default, or the server's.
 * On another model maker's provider, the workflow's and server's defaults are Claude models, so the
 * provider's own default stands in for them. A model given by a placeholder, such as `{{input.model}}`
 * from a webhook or MCP caller, is filled in and must be one the provider offers.
 */
export async function nodeModel({
  model,
  context,
  input = "",
  variables,
  providerId = "",
}: {
  model: string;
  context: RunContext;
  input?: string;
  variables?: ItemVariables;
  providerId?: string;
}): Promise<string> {
  const provider = await resolveProvider(providerId);
  const claude = isClaudeKind(provider.kind);
  const fallback = (own: string) =>
    claude
      ? resolveModel(own, context.workflow.defaultModel, DEFAULT_CLAUDE_MODEL)
      : own.trim() || provider.defaultModel || "";
  if (!model.includes("{{")) {
    return fallback(model);
  }

  const filled = renderWithFields({
    template: model,
    input,
    outputs: context.outputs,
    variables,
  }).trim();
  // An empty field falls back to the defaults, like an empty model.
  if (!filled) {
    return fallback("");
  }

  const shown = JSON.stringify(filled.slice(0, 80));
  const list = await listModelsFor(provider);
  const known = list.models.some((model) => model.id === filled);
  if (list.source === "api" ? !known : claude && !known && !MODEL_ID.test(filled)) {
    throw new Error(
      `The model ${shown} (from ${model.trim()}) isn't one this account can use. Use a model id such as ${list.models[0]?.id ?? DEFAULT_CLAUDE_MODEL}.`,
    );
  }

  return filled;
}
