import type { Workflow } from "#lib/common/types";

/** What the browser sends to have a workflow generated, before it is checked. */
export interface GenerateBody {
  description?: unknown;
  provider?: unknown;
  model?: unknown;
  current?: unknown;
  answers?: unknown;
  compact?: unknown;
}

/** What the model's last answer came to. */
export interface Attempt {
  workflow?: Workflow;
  problems: string[];
  reply?: Record<string, unknown>;
}
