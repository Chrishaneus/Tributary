import { tick } from "svelte";
import { api } from "#lib/client/api.ts";
import { DraftKeeper } from "#lib/client/editor/draft-keeper.svelte.ts";
import type { DraftStore } from "#lib/client/editor/drafts.ts";
import type { Draft } from "#lib/client/editor/types.ts";
import type { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
import { UnsavedChanges } from "#lib/client/editor/unsaved-changes.svelte.ts";
import { downloadWorkflow, readJsonFile } from "#lib/client/files.ts";
import { clearReview, setReview } from "#lib/client/state";
import { newWorkflowId, starterWorkflow } from "#lib/client/workflow-factory.ts";
import type { Preset, ReviewNote, Workflow } from "#lib/common/types";

interface DocumentsOptions {
  workflow: OpenWorkflow;
  /** The saved workflows the page was loaded with. */
  saved: Workflow[];
  draftStore: DraftStore;
  /** Shows a short message. */
  flash: (text: string) => void;
  /** Called when another workflow opens, to clear what belonged to the one before. */
  onopen: () => void;
  /** Brings the whole workflow into view. */
  fitView: () => void;
}

/**
 * Opening, saving, importing and deleting workflows, and the drafts of unsaved changes. Whatever replaces
 * the open workflow asks first when that has unsaved changes.
 * Create it while a component initializes, since it warns before the tab closes with unsaved changes.
 */
export class Documents {
  readonly drafts: DraftKeeper;
  #workflow: OpenWorkflow;
  /** Starts from the server-loaded list, then tracks saves and deletes made on this page. */
  #saved = $state.raw<Workflow[]>([]);
  #unsaved: UnsavedChanges;
  #flash: DocumentsOptions["flash"];
  #onopen: DocumentsOptions["onopen"];
  #fitView: DocumentsOptions["fitView"];

  constructor({
    workflow,
    saved,
    draftStore,
    flash,
    onopen,
    fitView,
  }: DocumentsOptions) {
    this.#workflow = workflow;
    this.#saved = saved;
    this.#flash = flash;
    this.#onopen = onopen;
    this.#fitView = fitView;
    this.#unsaved = new UnsavedChanges(() => {
      const { webhook: _webhook, ...content } = workflow.current();
      return JSON.stringify(content);
    });
    this.drafts = new DraftKeeper({
      store: draftStore,
      workflow,
      dirty: () => this.dirty,
      saved: () => this.#saved,
    });
  }

  get saved(): Workflow[] {
    return this.#saved;
  }

  /** Whether the open workflow has changed since it was last opened or saved. */
  get dirty(): boolean {
    return this.#unsaved.dirty;
  }

  /** Whether the open workflow has a saved copy. */
  get isSaved(): boolean {
    return this.find(this.#workflow.meta.id) !== undefined;
  }

  find(id: string): Workflow | undefined {
    return this.#saved.find((workflow) => workflow.id === id);
  }

  /** Opens a saved workflow. A newer draft of it, if there is one, is offered in the bar. */
  async open(workflow: Workflow) {
    if (this.#confirmDiscard()) {
      await this.#load(workflow);
    }
  }

  async openNew() {
    await this.open(starterWorkflow());
  }

  /** Opens a preset as a new, unsaved workflow so the preset itself never changes. */
  async openPreset(preset: Preset) {
    if (!this.#confirmDiscard()) {
      return;
    }

    const { category: _category, ...content } = preset;

    this.#flash(`Loaded preset "${preset.name}". Save to keep your changes.`);
    await this.#load({
      ...content,
      id: newWorkflowId(),
    });
  }

  /** Opens a workflow file as a new, unsaved workflow. */
  async importFile(file: File) {
    try {
      if (!this.#confirmDiscard()) {
        return;
      }

      const workflow = await api.importWorkflow(await readJsonFile(file));

      await this.#load({
        ...workflow,
        id: newWorkflowId(),
      });
      this.#flash(`Imported "${workflow.name}". Save to keep it.`);
    } catch (error) {
      this.#flash(`Import failed: ${(error as Error).message}`);
    }
  }

  /** Opens a generated workflow as a new, unsaved one, with what to check before running it. */
  async openGenerated(
    workflow: Omit<Workflow, "id">,
    notes: ReviewNote[],
    missingSecrets: string[],
  ) {
    if (!this.#confirmDiscard()) {
      return;
    }

    await this.#load({
      ...workflow,
      id: newWorkflowId(),
    });
    setReview(notes, missingSecrets);

    // Marked unsaved, so leaving warns first and a draft keeps it: it cost a model call to make.
    this.#unsaved.markUnsaved();
    this.#flash(`Generated "${workflow.name}". Review it, then save to keep it.`);
  }

  /** Opens a copy of the open workflow, with its unsaved changes. */
  async duplicateCurrent() {
    await this.#openCopy(this.#workflow.current());
  }

  /** Opens a copy of a saved workflow. */
  async duplicate(workflow: Workflow) {
    if (this.#isOpen(workflow)) {
      await this.duplicateCurrent();
    } else if (this.#confirmDiscard()) {
      await this.#openCopy(workflow);
    }
  }

  /** Opens a copy without the webhook or the MCP offer, and with the schedule and message trigger off. */
  async #openCopy(workflow: Workflow) {
    const { webhook: _token, mcp: _mcp, schedule, messages, ...content } = workflow;

    this.#flash("Opened a copy. Save to keep it.");
    await this.#load({
      ...content,
      id: newWorkflowId(),
      name: `${content.name} (copy)`,
      ...(schedule ? { schedule: { ...schedule, enabled: false } } : {}),
      ...(messages ? { messages: { ...messages, enabled: false } } : {}),
    });
  }

  /** Downloads a saved workflow, or the open one with its unsaved changes. */
  export(workflow: Workflow = this.#workflow.current()) {
    downloadWorkflow(this.#isOpen(workflow) ? this.#workflow.current() : workflow);
  }

  async save() {
    const sent = this.#unsaved.snapshot();
    try {
      const result = await api.saveWorkflow(this.#workflow.current());

      this.#saved = [result, ...this.#saved.filter((workflow) => workflow.id !== result.id)];
      // Another workflow may have been opened, or this one edited, while it was being saved.
      if (this.#isOpen(result)) {
        this.#unsaved.markSaved(sent);
        this.drafts.workflowSaved(result);
        this.drafts.write();
      }

      this.#flash("Saved");
    } catch (error) {
      this.#flash(`Save failed: ${(error as Error).message}`);
    }
  }

  /** Deletes a saved workflow, after asking. */
  async remove(workflow: Workflow) {
    if (!confirm(`Delete "${workflow.name}"? This can't be undone.`)) {
      return;
    }

    try {
      await api.deleteWorkflow(workflow.id);
    } catch (error) {
      this.#flash(`Couldn't delete "${workflow.name}": ${(error as Error).message}`);
      return;
    }

    this.#saved = this.#saved.filter((savedWorkflow) => savedWorkflow.id !== workflow.id);
    this.drafts.discard(workflow.id);
  }

  /** Turns the open workflow's webhook on or off, which the server saves right away. */
  async setWebhook(enabled: boolean) {
    try {
      const { id } = this.#workflow.meta;
      const { webhook, updatedAt } = await api.setWebhook(id, enabled);
      // Another workflow may have been opened meanwhile.
      if (this.#workflow.meta.id === id) {
        this.#workflow.meta.webhook = webhook ?? undefined;
        // The file was saved again, but that isn't a change made elsewhere.
        this.drafts.fileTouched(updatedAt);
      }

      this.#saved = this.#saved.map((workflow) =>
        workflow.id === id ? { ...workflow, webhook: webhook ?? undefined, updatedAt } : workflow,
      );
      this.#flash(enabled ? "Webhook on. Anyone with the URL and token can run this workflow." : "Webhook off");
    } catch (error) {
      this.#flash(`Couldn't change the webhook: ${(error as Error).message}`);
    }
  }

  /**
   * Opens a draft as unsaved changes. For a saved workflow it's one step on top of the saved copy, so Undo
   * goes back to that copy.
   */
  async restoreDraft(draft: Draft) {
    if (!this.#confirmDiscard()) {
      return;
    }

    this.drafts.restoring(draft);
    const copy = this.find(draft.workflow.id);
    if (copy) {
      await this.#load(copy, { offerDraft: false });
      this.#workflow.applyDraft(draft.workflow);
      await this.#showAll();
    } else {
      await this.#load(draft.workflow, { offerDraft: false });
      this.#unsaved.markUnsaved();
    }

    this.drafts.restored(draft);
    this.#flash("Restored the unsaved changes. Save to keep them.");
  }

  /** Deletes a draft picked in the sidebar, after asking. */
  discardDraft({ workflow }: Draft) {
    if (confirm(`Discard the unsaved changes to "${workflow.name}"? This can't be undone.`)) {
      this.drafts.discard(workflow.id);
    }
  }

  setDrafts(on: boolean) {
    this.drafts.setOn(on);
    this.#flash(
      on
        ? "Unsaved changes are kept in this browser until you save."
        : "Drafts are off. The ones kept in this browser are deleted.",
    );
  }

  /** Asks before throwing away unsaved changes; throwing them away also deletes their draft. */
  #confirmDiscard(): boolean {
    const hadChanges = this.dirty;
    if (!this.#unsaved.confirmDiscard(this.#workflow.meta.name)) {
      return false;
    }

    if (hadChanges) {
      this.drafts.changesDiscarded();
    }

    return true;
  }

  async #load(
    source: Workflow,
    { offerDraft = true } = {},
  ) {
    // Presets come from the page's reactive props; take a plain copy before editing.
    const workflow = $state.snapshot(source) as Workflow;

    this.drafts.opening(workflow, { offer: offerDraft });
    this.#workflow.open(workflow);
    clearReview();
    this.#onopen();
    this.#unsaved.markSaved();
    await this.#showAll();
  }

  /** Brings the workflow into view, once the canvas has its nodes. */
  async #showAll() {
    await tick();
    this.#fitView();
  }

  #isOpen({ id }: Workflow): boolean {
    return id === this.#workflow.meta.id;
  }
}
