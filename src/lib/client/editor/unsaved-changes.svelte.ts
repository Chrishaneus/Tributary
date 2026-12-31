/**
 * Tracks whether the workflow differs from what was last loaded or saved, by comparing a snapshot of
 * what Save would store. Warns before the tab is closed while there are unsaved changes.
 * Create it while a component initializes, so its effect is tied to that component.
 */
export class UnsavedChanges {
  #snapshot: () => string;
  #baseline = $state("");
  // Set for a restored draft of a workflow that was never saved: it has no saved copy to differ from.
  #forced = $state(false);

  /** True when the workflow has changed since it was last loaded or saved. */
  readonly dirty = $derived.by(() => this.#forced || this.#snapshot() !== this.#baseline);

  /** @param snapshot What Save would store, as a string. Reactive state read in it is tracked. */
  constructor(snapshot: () => string) {
    this.#snapshot = snapshot;
    this.#baseline = snapshot();

    $effect(() => {
      if (!this.dirty) {
        return;
      }

      const warn = (event: BeforeUnloadEvent) => event.preventDefault();

      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
    });
  }

  /** What Save would store now, to pass to `markSaved` once that is stored. */
  snapshot(): string {
    return this.#snapshot();
  }

  /** Marks a state as saved: the current one, or the one that was sent when saving took a while. */
  markSaved(snapshot = this.#snapshot()) {
    this.#baseline = snapshot;
    this.#forced = false;
  }

  /** Marks the workflow as having unsaved changes until it's saved or another one is loaded. */
  markUnsaved() {
    this.#forced = true;
  }

  /** Asks before throwing away unsaved changes. Returns true when it's fine to continue. */
  confirmDiscard(name: string): boolean {
    return !this.dirty || confirm(`Discard the unsaved changes to "${name}"?`);
  }
}
