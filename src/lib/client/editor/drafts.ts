import type { Workflow } from "#lib/common/types.ts";
import { toWorkflow } from "#lib/client/workflow-factory.ts";
import type { WorkflowMeta } from "#lib/client/types.ts";
import type { FlowNode } from "#lib/client/nodes/types.ts";
import type { Edge } from "@xyflow/svelte";

/**
 * Unsaved drafts: a copy of the open workflow kept in the browser's localStorage while it has unsaved
 * changes, so reloading the page, a crash or restarting the server doesn't lose the work. A draft holds
 * what Save would store, without the webhook token.
 */
export interface Draft {
  workflow: Workflow;
  /** When the draft was written, in milliseconds since the epoch. */
  savedAt: number;
  /** The saved copy's updatedAt when the draft's changes started; absent for a workflow never saved. */
  baseUpdatedAt?: string;
}

const PREFIX = "awa:draft:";
const OFF_KEY = "awa:drafts-off";
/** Drafts older than this are dropped when the editor starts. */
export const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

/** The page's localStorage, or undefined where there is none or it's blocked (it can throw on access). */
export function browserStorage(): Storage | undefined {
  try {
    return typeof localStorage === "undefined" ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

export class DraftStore {
  constructor(
    private storage: Storage | undefined,
    private now: () => number = Date.now,
  ) {}

  /** Drafts are on unless turned off in this browser. */
  get enabled(): boolean {
    return this.#try(() => this.storage?.getItem(OFF_KEY) !== "1", false);
  }

  /** Turning drafts off also deletes every draft kept so far. */
  setEnabled(on: boolean) {
    this.#try(() => {
      if (on) {
        this.storage?.removeItem(OFF_KEY);
      } else {
        for (const key of this.#keys()) {
          this.storage?.removeItem(key);
        }

        this.storage?.setItem(OFF_KEY, "1");
      }
    }, undefined);
  }

  /** Keeps a draft of the workflow. Returns false when drafts are off or the browser refused (storage full). */
  save(
    workflow: Workflow,
    baseUpdatedAt?: string,
  ): boolean {
    if (!this.storage || !this.enabled) {
      return false;
    }

    const { webhook: _token, updatedAt: _updated, ...rest } = workflow;
    const draft: Draft = { workflow: rest, savedAt: this.now(), ...(baseUpdatedAt ? { baseUpdatedAt } : {}) };

    return this.#try(() => {
      this.storage!.setItem(PREFIX + workflow.id, JSON.stringify(draft));
      return true;
    }, false);
  }

  get(id: string): Draft | undefined {
    const raw = this.#try(() => this.storage?.getItem(PREFIX + id) ?? null, null);
    if (raw === null) {
      return undefined;
    }

    try {
      const draft = JSON.parse(raw) as Draft;
      if (
        draft?.workflow?.id === id &&
        Array.isArray(draft.workflow.nodes) &&
        typeof draft.savedAt === "number"
      ) {
        return draft;
      }
    } catch {
      // Not a draft this version can read; drop it below.
    }

    this.remove(id);
    return undefined;
  }

  remove(id: string) {
    this.#try(() => this.storage?.removeItem(PREFIX + id), undefined);
  }

  /** Every readable draft, newest first. */
  list(): Draft[] {
    return this.#keys()
      .map((key) => this.get(key.slice(PREFIX.length)))
      .filter((draft): draft is Draft => draft !== undefined)
      .sort((first, second) => second.savedAt - first.savedAt);
  }

  /** Deletes drafts older than DRAFT_MAX_AGE_MS. */
  prune() {
    const cutoff = this.now() - DRAFT_MAX_AGE_MS;
    for (const draft of this.list()) {
      if (draft.savedAt < cutoff) {
        this.remove(draft.workflow.id);
      }
    }
  }

  #keys(): string[] {
    return this.#try(() => {
      const keys: string[] = [];
      for (let i = 0; i < (this.storage?.length ?? 0); i++) {
        const key = this.storage!.key(i);
        if (key?.startsWith(PREFIX)) {
          keys.push(key);
        }
      }

      return keys;
    }, []);
  }

  /** localStorage can throw (blocked, full, private mode); drafts are a safety net, so they fail quietly. */
  #try<T>(
    action: () => T,
    fallback: T,
  ): T {
    try {
      return action();
    } catch {
      return fallback;
    }
  }
}

/** JSON with object keys sorted, so the same content always gives the same text. */
function stableJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) =>
    inner && typeof inner === "object" && !Array.isArray(inner)
      ? Object.fromEntries(
          Object.entries(inner as Record<string, unknown>).sort(([first], [second]) => first.localeCompare(second)),
        )
      : inner,
  );
}

/** True when two workflows would save the same content (the webhook and save time aside). */
export function sameContent(
  first: Workflow,
  second: Workflow,
): boolean {
  const comparable = ({
    nodes,
    edges,
    updatedAt: _u,
    webhook: _w,
    ...meta
  }: Workflow) => stableJson(toWorkflow(meta as WorkflowMeta, nodes as FlowNode[], edges as Edge[]));
  return comparable(first) === comparable(second);
}

/**
 * Drafts worth offering, newest first: those with changes the saved copy doesn't have. Drafts that
 * match their saved copy (saved since, perhaps in another tab) are deleted. `skipId` leaves out the
 * workflow that's open.
 */
export function pendingDrafts(
  store: DraftStore,
  saved: Workflow[],
  skipId?: string,
): Draft[] {
  return store.list().filter((draft) => {
    if (draft.workflow.id === skipId) {
      return false;
    }

    const copy = saved.find((workflow) => workflow.id === draft.workflow.id);
    if (copy && sameContent(copy, draft.workflow)) {
      store.remove(draft.workflow.id);
      return false;
    }

    return true;
  });
}

/** True when the workflow was saved (here or in another tab) after the draft's changes started. */
export function savedSinceDraft(
  draft: Draft,
  saved: Workflow[],
): boolean {
  const copy = saved.find((workflow) => workflow.id === draft.workflow.id);
  return copy !== undefined && copy.updatedAt !== draft.baseUpdatedAt;
}

/** "14:05" for today, otherwise the date and time, in the user's locale. */
export function draftTime(
  savedAt: number,
  now = Date.now(),
): string {
  const at = new Date(savedAt);
  const sameDay = at.toDateString() === new Date(now).toDateString();

  return sameDay
    ? at.toLocaleTimeString(undefined, {
        hour: "2-digit",
        minute: "2-digit",
      })
    : at.toLocaleString(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      });
}
