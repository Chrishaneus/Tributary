import { ALL_EFFORTS, MODEL_LINES } from "#lib/common/constants";
import type { ProviderSummary } from "#lib/common/providers";
import type { ModelOption, Effort } from "#lib/common/types";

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

/**
 * Whether to offer the effort setting. It's hidden for another model maker's model that takes none; a Claude
 * model that takes none is an error, so there the setting stays in view.
 */
export const offersEffort = (
  info: ModelOption | undefined,
  provider: ProviderSummary | undefined,
) => provider?.features.effort !== false && (provider?.claude !== false || info?.efforts?.length !== 0);

/** The level a model that takes `efforts` runs with: the wanted one, else the next lower, else its lowest. */
export function nearestEffort(
  efforts: Effort[],
  wanted: Effort,
): Effort | undefined {
  const lower = ALL_EFFORTS.slice(0, ALL_EFFORTS.indexOf(wanted) + 1).reverse();
  return lower.find((level) => efforts.includes(level)) ?? ALL_EFFORTS.find((level) => efforts.includes(level));
}

/** The largest max tokens to offer for a model. */
export const maxTokensFor = (info: ModelOption | undefined) => info?.maxTokens ?? 128_000;
