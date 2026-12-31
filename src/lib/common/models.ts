import type { Effort } from "#lib/common/types.ts";

export interface ModelOption {
  id: string;
  label: string;
  /** The model's line (opus, sonnet, haiku, fable, mythos), for suggesting a replacement. */
  line?: string;
  /** The largest max tokens it accepts, when known. */
  maxTokens?: number;
  /** The effort levels it accepts, when known. */
  efforts?: Effort[];
  /** Whether it can think (and show a summary of its thinking), when known. */
  thinking?: boolean;
  /** Whether it can use Anthropic's web search and fetch tools, when known. */
  webTools?: boolean;
  /** Set for a model that still answers but is being retired: when, if a date is set. */
  deprecated?: { retiresAt?: string };
}

const ALL_EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

/** Shown when the Models API can't be reached (no credentials, mock mode, offline). */
export const BUILTIN_MODELS: ModelOption[] = [
  {
    id: "claude-opus-5-6",
    label: "Claude Opus 5.6",
    line: "opus",
    maxTokens: 128_000,
    efforts: ALL_EFFORTS,
    thinking: true,
    webTools: true,
  },
  {
    id: "claude-sonnet-5-6",
    label: "Claude Sonnet 5.6",
    line: "sonnet",
    maxTokens: 128_000,
    efforts: ALL_EFFORTS,
    thinking: true,
    webTools: true,
  },
  {
    id: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    line: "opus",
    maxTokens: 128_000,
    efforts: ALL_EFFORTS,
    thinking: true,
    webTools: true,
  },
  {
    id: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    line: "sonnet",
    maxTokens: 128_000,
    efforts: ALL_EFFORTS,
    thinking: true,
    webTools: true,
  },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5", line: "haiku", efforts: ALL_EFFORTS, thinking: true },
  {
    id: "claude-fable-5-2",
    label: "Claude Fable 5.2",
    line: "fable",
    maxTokens: 128_000,
    efforts: ALL_EFFORTS,
    thinking: true,
    webTools: true,
  },
];

export interface ModelList {
  models: ModelOption[];
  /** "api" when the list came from the Models API, "builtin" when it's the fallback list. */
  source: "api" | "builtin";
}

/**
 * The model a node runs with: its own, else its workflow's default, else the server's
 * (DEFAULT_CLAUDE_MODEL).
 */
export function resolveModel(nodeModel: string, workflowDefault: string | undefined, serverDefault: string): string {
  return nodeModel.trim() || workflowDefault?.trim() || serverDefault;
}

const LINES = ["opus", "sonnet", "haiku", "fable", "mythos"];

/**
 * A model to use instead of `id`: the newest one on offer from the same line (the list is newest
 * first), else the first model on offer that isn't being retired.
 */
export function suggestReplacement(id: string, models: ModelOption[]): ModelOption | undefined {
  const current = models.filter((m) => !m.deprecated && m.id !== id);
  const line = models.find((m) => m.id === id)?.line ?? LINES.find((l) => id.includes(l));
  return current.find((m) => line && (m.line ?? LINES.find((l) => m.id.includes(l))) === line) ?? current[0];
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
  }[] = offered.map((e) => ({ value: e, label: e }));
  if (!offered.includes(current)) options.push({ value: current, label: `${current} (not supported)` });

  return options;
}

/** The largest max tokens to offer for a model. */
export const maxTokensFor = (info: ModelOption | undefined) => info?.maxTokens ?? 128_000;
