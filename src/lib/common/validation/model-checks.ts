// Checks of the models Claude, Classify and Agent nodes use, against the list of models on offer:
// models that aren't offered (retired, mistyped, or from an imported workflow) or are being retired,
// and settings the chosen model doesn't support.
import { resolveModel, suggestReplacement, type ModelList, type ModelOption } from "#lib/common/models.ts";
import type { Workflow, WorkflowNode } from "#lib/common/types.ts";
import type { Issue } from "#lib/common/validation.ts";

export interface ModelCheckOptions {
  models: ModelList;
  /** The server's default model (DEFAULT_CLAUDE_MODEL). */
  serverDefault: string;
}

type At = (severity: Issue["severity"], message: string) => void;

/** Node kinds that have a model. */
const MODEL_KINDS = new Set(["claude", "classify", "agent"]);

const hasPlaceholder = (model: string) => model.includes("{{");

/** " Try Claude Sonnet 5.5 (claude-sonnet-5-5)." when there's something to suggest. */
function tryInstead(id: string, models: ModelOption[]): string {
  const other = suggestReplacement(id, models);
  return other ? ` Try ${other.label} (${other.id}).` : "";
}

/** Problems with a model someone chose (a node's own, or the workflow's default). */
function checkChoice(id: string, options: ModelCheckOptions, at: At, what: string) {
  const { models, source } = options.models;
  const info = models.find((m) => m.id === id);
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

/** Settings the model the node runs with doesn't support. */
function checkSettings(node: WorkflowNode, info: ModelOption, at: At) {
  const { data } = node;
  if (data.kind !== "claude" && data.kind !== "classify" && data.kind !== "agent") return;
  const c = data.config;
  if (info.efforts && !info.efforts.includes(c.effort)) {
    at(
      "error",
      info.efforts.length
        ? `${info.label} doesn't take the effort "${c.effort}"; choose ${info.efforts.join(", ")}.`
        : `${info.label} doesn't take an effort setting.`,
    );
  }
  if ((data.kind === "claude" || data.kind === "agent") && info.maxTokens && data.config.maxTokens > info.maxTokens) {
    at("error", `${info.label} answers with at most ${info.maxTokens.toLocaleString("en")} max tokens.`);
  }
  if (data.kind === "claude" && data.config.showThinking && info.thinking === false) {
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
  if (workflowDefault) {
    checkChoice(
      workflowDefault,
      options,
      (severity, message) => issues.push({ severity, message }),
      "The default model",
    );
  }
  for (const node of workflow.nodes) {
    if (!MODEL_KINDS.has(node.data.kind)) continue;
    const at: At = (severity, message) => issues.push({ nodeId: node.id, severity, message });
    const own = String((node.data.config as { model: string }).model).trim();
    // A model from a placeholder is checked when the node runs.
    if (hasPlaceholder(own)) continue;
    // A node on the default model is covered by the default's own check.
    if (own) checkChoice(own, options, at, "The model");
    const effective = resolveModel(own, workflowDefault, options.serverDefault);
    const info = options.models.models.find((m) => m.id === effective);
    if (info) checkSettings(node, info, at);

    const fallback = String((node.data.config as { fallbackModel?: string }).fallbackModel ?? "").trim();
    if (fallback) {
      if (fallback === effective) at("warning", "The fallback model is the same as the model, so it won't help.");
      else checkChoice(fallback, options, at, "The fallback model");
    }
  }
}
