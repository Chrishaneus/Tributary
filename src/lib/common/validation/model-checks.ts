// Checks of the models Claude, Classify and Agent nodes use, against the list of models on offer:
// models that aren't offered (retired, mistyped, or from an imported workflow) or are being retired,
// and settings the chosen model doesn't support.
import { resolveModel, suggestReplacement } from "#lib/common/models.ts";
import type { ModelList, ModelOption, Workflow, WorkflowNode } from "#lib/common/types.ts";
import { hasModel } from "#lib/common/nodes/specs/index.ts";
import type { Issue } from "#lib/common/validation.ts";
import type { ProviderSummary } from "#lib/common/providers/types.ts";

export interface ModelCheckOptions {
  /** The default provider's models. */
  models: ModelList;
  /** The server's default model (DEFAULT_CLAUDE_MODEL). */
  serverDefault: string;
  /** The providers set up, and the one nodes use when they don't choose one; without them, all nodes use `models`. */
  providers?: {
    list: ProviderSummary[];
    resolvedDefault: string;
  };
  /** A provider's models, when known. */
  modelsFor?: (providerId: string) => ModelList | undefined;
}

type At = (severity: Issue["severity"], message: string) => void;

const hasPlaceholder = (model: string) => model.includes("{{");

/** " Try Claude Sonnet 5.5 (claude-sonnet-5-5)." when there's something to suggest. */
function tryInstead(
  id: string,
  models: ModelOption[],
): string {
  const other = suggestReplacement(id, models);
  return other ? ` Try ${other.label} (${other.id}).` : "";
}

/** Problems with a model someone chose (a node's own, or the workflow's default). */
function checkChoice({
  id,
  list,
  at,
  what,
}: {
  id: string;
  list: ModelList;
  at: At;
  what: string;
}) {
  const { models, source } = list;
  const info = models.find((model) => model.id === id);
  // The built-in list is short; only the Models API's list is complete enough to call a model unknown.
  if (!info && source === "api") {
    at(
      "warning",
      `${what} "${id}" isn't one of the models this account can use: it may be retired, mistyped or from another account.${tryInstead(id, models)}`,
    );
  }

  if (info?.deprecated) {
    const when = info.deprecated.retiresAt ? ` on ${info.deprecated.retiresAt.slice(0, 10)}` : "";
    at("warning", `${what} ${info.label} is being retired${when}.${tryInstead(id, models)}`);
  }
}

/** Settings the node's provider can't do. */
function checkProviderSettings(
  node: WorkflowNode,
  provider: ProviderSummary,
  at: At,
) {
  const { data } = node;
  if (data.kind !== "claude" && data.kind !== "agent") {
    return;
  }

  const config = data.config;
  const name = provider.label || provider.id;
  if (config.webSearch && !provider.features.webSearch) {
    at("error", `${name} doesn't offer web search.`);
  }

  if (config.webFetch && !provider.features.webFetch) {
    at("error", `${name} doesn't offer web fetch.`);
  }

  if (
    data.kind === "claude" &&
    data.config.showThinking &&
    !provider.features.thinking
  ) {
    at("error", `${name} doesn't show summaries of the model's thinking.`);
  }
}

/** Settings the model the node runs with doesn't support. */
function checkSettings(
  node: WorkflowNode,
  info: ModelOption,
  at: At,
) {
  const { data } = node;
  if (!hasModel(data)) {
    return;
  }

  const config = data.config;
  if (info.efforts && !info.efforts.includes(config.effort)) {
    at(
      "error",
      info.efforts.length
        ? `${info.label} doesn't take the effort "${config.effort}"; choose ${info.efforts.join(", ")}.`
        : `${info.label} doesn't take an effort setting.`,
    );
  }

  if (
    (data.kind === "claude" || data.kind === "agent") &&
    info.maxTokens &&
    data.config.maxTokens > info.maxTokens
  ) {
    at("error", `${info.label} answers with at most ${info.maxTokens.toLocaleString("en")} max tokens.`);
  }

  if (
    data.kind === "claude" &&
    data.config.showThinking &&
    info.thinking === false
  ) {
    at("error", `${info.label} doesn't think, so there's no thinking to show.`);
  }

  if (
    (data.kind === "claude" || data.kind === "agent") &&
    (data.config.webSearch || data.config.webFetch) &&
    info.webTools === false
  ) {
    at("error", `${info.label} can't use the web search and fetch tools.`);
  }
}

/** Adds the model problems of the workflow and its nodes to `issues`. */
export function checkModels(
  workflow: Pick<Workflow, "nodes" | "defaultModel">,
  options: ModelCheckOptions,
  issues: Issue[],
) {
  const workflowDefault = workflow.defaultModel?.trim() ?? "";
  const defaultProvider = options.providers?.list.find(
    (provider) => provider.id === options.providers?.resolvedDefault,
  );
  // The workflow's default model is a Claude model; it's checked against the default provider's list only
  // when that provider runs Claude.
  if (
    workflowDefault &&
    (!defaultProvider || defaultProvider.claude)
  ) {
    checkChoice({
      id: workflowDefault,
      list: options.models,
      at: (
        severity,
        message,
      ) =>
        issues.push({
          severity,
          message,
        }),
      what: "The default model",
    });
  }

  for (const node of workflow.nodes) {
    if (!hasModel(node.data)) {
      continue;
    }

    const at: At = (
      severity,
      message,
    ) =>
      issues.push({
        nodeId: node.id,
        severity,
        message,
      });
    const { config } = node.data;
    // Workflows saved by older versions may lack some settings.
    const providerId = (config.provider ?? "").trim();
    let provider = defaultProvider;
    let list: ModelList | undefined = options.models;
    if (providerId && options.providers) {
      provider = options.providers.list.find((provider) => provider.id === providerId);
      if (!provider) {
        at("error", `The provider "${providerId}" isn't set up. Add it under Settings › Providers, or choose another.`);
        continue;
      }

      list = providerId === options.providers.resolvedDefault ? options.models : options.modelsFor?.(providerId);
    }

    if (provider) {
      checkProviderSettings(node, provider, at);
    }

    const own = String(config.model).trim();
    // A model from a placeholder is checked when the node runs.
    if (hasPlaceholder(own)) {
      continue;
    }

    const claude = !provider || provider.claude;
    const effective = claude
      ? resolveModel(own, workflowDefault, options.serverDefault)
      : own || provider?.defaultModel || "";
    if (!effective) {
      at("error", "Choose the model to use.");
      continue;
    }

    // A node on the default model is covered by the default's own check.
    if (
      list &&
      (own || !claude)
    ) {
      checkChoice({
        id: effective,
        list,
        at,
        what: "The model",
      });
    }

    const info = list?.models.find((model) => model.id === effective);
    if (info) {
      checkSettings(node, info, at);
    }

    const fallback = String(config.fallbackModel ?? "").trim();
    if (fallback) {
      if (fallback === effective) {
        at("warning", "The fallback model is the same as the model, so it won't help.");
      } else if (list) {
        checkChoice({
          id: fallback,
          list,
          at,
          what: "The fallback model",
        });
      }
    }
  }
}
