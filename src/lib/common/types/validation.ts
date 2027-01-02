import type { ProviderSummary } from "#lib/common/providers";
import type { ModelList } from "#lib/common/types/models.ts";

export interface Issue {
  /** The node the problem is on; absent for problems with the workflow as a whole. */
  nodeId?: string;
  /** Errors stop a run from starting; warnings don't. */
  severity: "error" | "warning";
  message: string;
}

/** Reports one problem on the node being checked. */
export type Report = (severity: Issue["severity"], message: string) => void;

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
