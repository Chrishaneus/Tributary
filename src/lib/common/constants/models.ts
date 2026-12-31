import type { ModelOption, Effort } from "#lib/common/types.ts";

/** The server's default model, when neither a node nor its workflow chooses one (DEFAULT_CLAUDE_MODEL overrides it). */
export const DEFAULT_MODEL = "claude-opus-5-5";

export const ALL_EFFORTS: Effort[] = ["low", "medium", "high", "xhigh", "max"];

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

export const MODEL_LINES = ["opus", "sonnet", "haiku", "fable", "mythos"];
