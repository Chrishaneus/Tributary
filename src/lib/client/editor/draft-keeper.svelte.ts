import { pendingDrafts, sameContent, savedSinceDraft, type DraftStore } from "#lib/client/editor/drafts.ts";
import type { Draft } from "#lib/client/editor/types.ts";
import type { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
import type { Workflow } from "#lib/common/types";

/** How long after the last change the draft is written. */
const WRITE_DELAY_MS = 1000;

interface DraftKeeperOptions {
  store: DraftStore;
  workflow: OpenWorkflow;
  /** Whether the open workflow has unsaved changes. */
  dirty: () => boolean;
  /** The saved workflows. */
  saved: () => Workflow[];
}

/**
 * Keeps a draft of the open workflow while it has unsaved changes (see drafts.ts), and offers the drafts
 * left from before. `start`, `writeSoon` and the getters are for a component to call.
 */
export class DraftKeeper {
  #store: DraftStore;
  #workflow: OpenWorkflow;
  #dirty: () => boolean;
  #saved: () => Workflow[];
  #on = $state(false);
  #offered = $state.raw<Draft | null>(null);
  /** Changes when drafts are written or deleted, so the sidebar's list follows. */
  #version = $state(0);
  /** The saved copy's updatedAt when the open workflow's unsaved changes started. */
  #baseUpdatedAt: string | undefined;

  /** Drafts of the other workflows, for the sidebar: they can be found there as well as in the bar. */
  readonly others: Draft[] = $derived.by(() => {
    void this.#version;
    return this.#on ? this.#pending() : [];
  });

  constructor({
    store,
    workflow,
    dirty,
    saved,
  }: DraftKeeperOptions) {
    this.#store = store;
    this.#workflow = workflow;
    this.#dirty = dirty;
    this.#saved = saved;
    this.#on = store.enabled;
  }

  /** Whether drafts are kept in this browser. */
  get on(): boolean {
    return this.#on;
  }

  /**
   * The draft the bar offers to restore. While it's for the open workflow, that workflow's draft is left
   * alone, so the one on offer isn't overwritten before the user decides.
   */
  get offered(): Draft | null {
    return this.#offered;
  }

  /** Whether the offered draft's workflow was saved after the draft's changes started. */
  get offeredSavedSince(): boolean {
    return this.#offered ? savedSinceDraft(this.#offered, this.#saved()) : false;
  }

  /** Offers the newest draft, and writes the open workflow's when the page is hidden or closed. Returns the cleanup. */
  start(): () => void {
    this.#store.prune();
    this.#offerNext();
    const flush = () => this.write();
    const flushIfHidden = () => document.visibilityState === "hidden" && this.write();

    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", flushIfHidden);

    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", flushIfHidden);
    };
  }

  /** Keeps a draft of the open workflow, or deletes it when there are no unsaved changes. */
  write() {
    const { id } = this.#workflow.meta;
    if (!this.#on || this.#isOffered(id)) {
      return;
    }

    if (this.#dirty()) {
      this.#store.save(this.#workflow.current(), this.#baseUpdatedAt);
    } else {
      this.#store.remove(id);
    }

    this.#version++;
  }

  /** Writes the draft after a pause. Returns what cancels it, for use as an effect: it runs again at each edit. */
  writeSoon(): () => void {
    // Tracks every edit, and the switches that change what `write` does.
    this.#workflow.trackEdits();
    void [this.#dirty(), this.#on, this.#offered];
    const timer = setTimeout(() => this.write(), WRITE_DELAY_MS);

    return () => clearTimeout(timer);
  }

  /** Turns drafts on, or off, which deletes the ones kept so far. */
  setOn(on: boolean) {
    this.#store.setEnabled(on);
    this.#on = on;
    this.#version++;

    if (on) {
      this.write();
    } else {
      this.#offered = null;
    }
  }

  /** For a workflow that's about to open: offers its draft, if it has one with other content. */
  opening(
    workflow: Workflow,
    { offer }: { offer: boolean },
  ) {
    this.#baseUpdatedAt = this.#savedCopy(workflow.id)?.updatedAt;
    if (!offer) {
      return;
    }

    const draft = this.#store.get(workflow.id);
    if (draft && sameContent(draft.workflow, workflow)) {
      this.#store.remove(workflow.id);
    } else if (draft) {
      this.#offered = draft;
    } else if (this.#isOffered(workflow.id)) {
      this.#offered = null;
    }
  }

  /** Stops offering a draft that's about to be restored. */
  restoring(draft: Draft) {
    if (this.#isOffered(draft.workflow.id)) {
      this.#offered = null;
    }
  }

  /** Continues from a restored draft, which is now the open workflow. */
  restored(draft: Draft) {
    this.#baseUpdatedAt = draft.baseUpdatedAt;
    this.#version++;
  }

  /** The open workflow was saved, so its draft isn't needed any more. */
  workflowSaved({
    id,
    updatedAt,
  }: Workflow) {
    this.#baseUpdatedAt = updatedAt;
    this.#store.remove(id);
    if (this.#isOffered(id)) {
      this.#offered = null;
    }
  }

  /**
   * The server saved the open workflow's file again without a change made elsewhere, such as when its
   * webhook is turned on. Call it before the saved list has the new time.
   */
  fileTouched(updatedAt: string | undefined) {
    const copy = this.#savedCopy(this.#workflow.meta.id);
    if (updatedAt && this.#baseUpdatedAt === copy?.updatedAt) {
      this.#baseUpdatedAt = updatedAt;
    }
  }

  /** Deletes the open workflow's draft with the changes the user threw away, unless it's an older one on offer. */
  changesDiscarded() {
    const { id } = this.#workflow.meta;
    if (!this.#isOffered(id)) {
      this.#store.remove(id);
    }
  }

  /** Deletes a workflow's draft, and offers the next one if it was on offer. */
  discard(id: string) {
    this.#store.remove(id);
    if (this.#isOffered(id)) {
      this.#offerNext();
    }

    this.#version++;
  }

  #isOffered(id: string): boolean {
    return this.#offered?.workflow.id === id;
  }

  #savedCopy(id: string): Workflow | undefined {
    return this.#saved().find((workflow) => workflow.id === id);
  }

  #offerNext() {
    this.#offered = this.#pending()[0] ?? null;
  }

  /** The other workflows' drafts with changes their saved copies don't have, newest first. */
  #pending(): Draft[] {
    return pendingDrafts(this.#store, this.#saved(), this.#workflow.meta.id);
  }
}
