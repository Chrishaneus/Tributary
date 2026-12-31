import { ALL_EFFORTS, MODEL_LINES } from "#lib/common/constants/models.ts";
import type { ModelOption, Effort } from "#lib/common/types.ts";

/**
 * The model a node runs with: its own, else its workflow's default, else the server's
 * (DEFAULT_CLAUDE_MODEL).
 */
export function resolveModel(
  nodeModel: string,
  workflowDefault: string | undefined,
  serverDefault: string,
): string {
  return nodeModel.trim() || workflowDefault?.trim() || serverDefault;
}

/**
 * A model to use instead of `id`: the newest one on offer from the same line (the list is newest
 * first), else the first model on offer that isn't being retired.
 */
export function suggestReplacement(
  id: string,
  models: ModelOption[],
): ModelOption | undefined {
  const current = models.filter((model) => !model.deprecated && model.id !== id);
  const line = models.find((model) => model.id === id)?.line ?? MODEL_LINES.find((line) => id.includes(line));

  return (
    current.find((model) => line && (model.line ?? MODEL_LINES.find((line) => model.id.includes(line))) === line) ??
    current[0]
  );
}

/**
 * The effort levels to offer for a model: the ones it takes (all, when that isn't known), plus `current`
 * marked as unsupported when it isn't one of them, so the setting still shows what's chosen.
 */
export function effortOptions(
  info: ModelOption | undefined,
  current: Effort,
): {
  value: Effort;
  label: string;
}[] {
  const offered = info?.efforts ?? ALL_EFFORTS;
  const options: {
    value: Effort;
    label: string;
  }[] = offered.map((level) => ({ value: level, label: level }));
  if (!offered.includes(current)) {
    options.push({
      value: current,
      label: `${current} (not supported)`,
    });
  }

  return options;
}

/** The largest max tokens to offer for a model. */
export const maxTokensFor = (info: ModelOption | undefined) => info?.maxTokens ?? 128_000;
