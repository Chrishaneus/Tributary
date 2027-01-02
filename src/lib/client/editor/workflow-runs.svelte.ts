import { api } from "#lib/client/api/endpoints.ts";
import type { WorkflowRunsOptions } from "#lib/client/editor/types.ts";
import { RunSession } from "#lib/client/state";
import type { RunRecord } from "#lib/common/types";
import { hasErrors } from "#lib/common/validation/validate-workflow.ts";

/** Running the open workflow, and showing its past runs on the canvas. */
export class WorkflowRuns {
  readonly session: RunSession;
  /** What the next run starts with. */
  input = $state("");
  #workflow: WorkflowRunsOptions["workflow"];
  #issues: WorkflowRunsOptions["issues"];
  #flash: WorkflowRunsOptions["flash"];
  /** The past run asked for last, so a slower answer about another one isn't shown. */
  #asked: symbol | null = null;

  constructor({
    workflow,
    issues,
    flash,
  }: WorkflowRunsOptions) {
    this.#workflow = workflow;
    this.#issues = issues;
    this.#flash = flash;
    this.session = new RunSession((id) => workflow.labelOf(id));
  }

  /** Starts a run, unless one is going or the workflow has problems. */
  start() {
    if (this.session.running) {
      return;
    }

    this.#workflow.select(null);
    if (hasErrors(this.#issues())) {
      this.#flash("Fix the problems listed in the side panel before running.");
      return;
    }

    void this.session.start(this.#workflow.current(), this.input);
  }

  /** For when another workflow opens: shows its run if one is going, and otherwise none. */
  workflowOpened() {
    this.session.open(this.#workflow.meta.id);
    this.input = "";
  }

  /** Shows a past run on the canvas. */
  async show(runId: string) {
    if (this.#isBusy()) {
      return;
    }

    try {
      const run = await this.#pastRun(runId);
      if (run && !this.#isBusy()) {
        this.session.show(
          run,
          this.#workflow.nodes.map((node) => node.id),
        );
      }
    } catch (error) {
      this.#flash(`Couldn't open the run: ${(error as Error).message}`, "error");
    }
  }

  /** What a past run started with. */
  async inputOf(runId: string): Promise<string> {
    return (await api.getRun(this.#workflow.meta.id, runId)).input;
  }

  /** Runs the workflow as it is now, with a past run's input. */
  async rerun(runId: string) {
    if (this.#isBusy()) {
      return;
    }

    const run = await this.#pastRun(runId);
    if (run) {
      this.input = run.input;
      this.start();
    }
  }

  /** Whether a run is on the canvas, which a past one can't take the place of. Says so. */
  #isBusy(): boolean {
    if (this.session.running) {
      this.#flash("A run is going. Stop it or wait for it to finish first.");
    }

    return this.session.running;
  }

  /** A past run, or nothing when another one was asked for or another workflow opened while it was loading. */
  async #pastRun(runId: string): Promise<RunRecord | undefined> {
    const { id } = this.#workflow.meta;
    const asked = Symbol(runId);

    this.#asked = asked;
    const run = await api.getRun(id, runId);

    return this.#asked === asked && this.#workflow.meta.id === id ? run : undefined;
  }
}
