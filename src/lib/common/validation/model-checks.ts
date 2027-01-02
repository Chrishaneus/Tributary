// Checks of the models Claude, Classify and Agent nodes use, against the list of models on offer:
// models that aren't offered (retired, mistyped, or from an imported workflow) or are being retired,
// and settings the chosen model doesn't support.
import type {
  ModelCheckOptions,
  ModelList,
  ModelOption,
  Workflow,
  WorkflowNode,
  Issue,
  Report,
} from "#lib/common/types";
import {
  nearestEffort,
  resolveModel,
  suggestReplacement,
} from "#lib/common/models/model-options.ts";
import { hasModel } from "#lib/common/nodes/specs";
import type { ProviderSummary } from "#lib/common/providers";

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
  at: Report;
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
  at: Report,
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

/**
 * Settings the model the node runs with doesn't support. Other model makers' models run with the nearest
 * effort they take, or with none, so that's no error.
 */
function checkSettings({
  node,
  info,
  claude,
  at,
}: {
  node: WorkflowNode;
  info: ModelOption;
  claude: boolean;
  at: Report;
}) {
  const { data } = node;
  if (!hasModel(data)) {
    return;
  }

  const config = data.config;
  const nearest = claude ? undefined : nearestEffort(info.efforts ?? [], config.effort);
  if (nearest && nearest !== config.effort) {
    at("warning", `${info.label} doesn't take the effort "${config.effort}"; it runs with "${nearest}".`);
  }

  if (
    claude &&
    info.efforts &&
    !info.efforts.includes(config.effort)
  ) {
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

/** The provider a node's settings name and its models, or nothing when it isn't set up. */
function providerOf(
  providerId: string,
  {
    providers,
    models,
    modelsFor,
  }: ModelCheckOptions,
):
  | {
      provider?: ProviderSummary;
      list?: ModelList;
    }
  | undefined {
  if (!providerId || !providers) {
    return { provider: defaultProviderOf(providers), list: models };
  }

  const provider = providers.list.find((provider) => provider.id === providerId);

  return provider && { provider, list: providerId === providers.resolvedDefault ? models : modelsFor?.(providerId) };
}

const defaultProviderOf = (providers: ModelCheckOptions["providers"]) =>
  providers?.list.find((provider) => provider.id === providers.resolvedDefault);

function checkFallback({
  fallback,
  model,
  list,
  at,
}: {
  fallback: string;
  model: string;
  list?: ModelList;
  at: Report;
}) {
  if (fallback === model) {
    at("warning", "The fallback model is the same as the model, so it won't help.");
  } else if (fallback && list) {
    checkChoice({
      id: fallback,
      list,
      at,
      what: "The fallback model",
    });
  }
}

/** The problems with one node's provider, model and settings. */
function checkNodeModel({
  node,
  workflowDefault,
  options,
  at,
}: {
  node: WorkflowNode;
  workflowDefault: string;
  options: ModelCheckOptions;
  at: Report;
}) {
  if (!hasModel(node.data)) {
    return;
  }

  const { config } = node.data;
  // Workflows saved by older versions may lack some settings.
  const providerId = (config.provider ?? "").trim();
  const found = providerOf(providerId, options);
  if (!found) {
    at("error", `The provider "${providerId}" isn't set up. Add it under Settings › Providers, or choose another.`);
    return;
  }

  const { provider, list } = found;
  if (provider) {
    checkProviderSettings(node, provider, at);
  }

  const own = String(config.model).trim();
  // A model from a placeholder is checked when the node runs.
  if (hasPlaceholder(own)) {
    return;
  }

  const claude = !provider || provider.claude;
  const model = claude
    ? resolveModel(own, workflowDefault, options.serverDefault)
    : own || provider?.defaultModel || "";
  if (!model) {
    at("error", "Choose the model to use.");
    return;
  }

  // A node on the default model is covered by the default's own check.
  if (
    list &&
    (own || !claude)
  ) {
    checkChoice({
      id: model,
      list,
      at,
      what: "The model",
    });
  }

  const info = list?.models.find((option) => option.id === model);
  if (info) {
    checkSettings({
      node,
      info,
      claude,
      at,
    });
  }

  checkFallback({
    fallback: String(config.fallbackModel ?? "").trim(),
    model,
    list,
    at,
  });
}

/** Adds the model problems of the workflow and its nodes to `issues`. */
export function checkModels(
  workflow: Pick<Workflow, "nodes" | "defaultModel">,
  options: ModelCheckOptions,
  issues: Issue[],
) {
  const report =
    (place: Pick<Issue, "nodeId">): Report =>
    (
      severity,
      message,
    ) =>
      issues.push({
        ...place,
        severity,
        message,
      });
  const workflowDefault = workflow.defaultModel?.trim() ?? "";
  const defaultProvider = defaultProviderOf(options.providers);
  // The workflow's default model is a Claude model; it's checked against the default provider's list only
  // when that provider runs Claude.
  if (
    workflowDefault &&
    (!defaultProvider || defaultProvider.claude)
  ) {
    checkChoice({
      id: workflowDefault,
      list: options.models,
      at: report({}),
      what: "The default model",
    });
  }

  for (const node of workflow.nodes) {
    checkNodeModel({
      node,
      workflowDefault,
      options,
      at: report({ nodeId: node.id }),
    });
  }
}
