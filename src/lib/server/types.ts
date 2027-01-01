import type { PendingApproval } from "#lib/common/types";
import type { Cron } from "croner";

/** A service's reply, read whole. */
export interface Reply<T extends object = Record<string, unknown>> {
  text: string;
  /** The reply's fields; none when it isn't a JSON object, which failed replies often aren't. */
  data: Partial<T>;
}

/** An approval waiting for a person, and how to answer it. */
export interface WaitingApproval {
  info: PendingApproval;
  resolve: (decision: { approved: boolean; note: string }) => void;
}

/** A scheduled workflow's job, and the runs of it under way (so they can be stopped). */
export interface ScheduledJob {
  cron: Cron;
  running: Set<AbortController>;
}

/** What the browser sends to have a workflow generated, before it is checked. */
export interface GenerateBody {
  description?: unknown;
  provider?: unknown;
  model?: unknown;
  current?: unknown;
  answers?: unknown;
  compact?: unknown;
}
