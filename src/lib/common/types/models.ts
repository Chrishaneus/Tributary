import type { Effort } from "#lib/common/types/nodes.ts";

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

export interface ModelList {
  models: ModelOption[];
  /** "api" when the list came from the Models API, "builtin" when it's the fallback list. */
  source: "api" | "builtin";
}
