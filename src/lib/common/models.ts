export interface ModelOption {
  id: string;
  label: string;
}

/** Shown when the Models API can't be reached (no credentials, mock mode, offline). */
export const BUILTIN_MODELS: ModelOption[] = [
  { id: "claude-opus-5-5", label: "Claude Opus 5.5" },
  { id: "claude-sonnet-5-5", label: "Claude Sonnet 5.5" },
  { id: "claude-haiku-5-5", label: "Claude Haiku 5.5" },
  { id: "claude-fable-5-2", label: "Claude Fable 5.2" },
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
