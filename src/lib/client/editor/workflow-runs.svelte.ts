import { api } from "#lib/client/api/endpoints.ts";
import type { WorkflowRunsOptions } from "#lib/client/editor/types.ts";
import { RunSession } from "#lib/client/state";
import { hasErrors } from "#lib/common/validation/validate-workflow.ts";

/** Running the open workflow, and showing its past runs on the canvas. */
export class WorkflowRuns {
  readonly session: RunSession;
  /** What the next run starts with. */
  input = $state("");
  #workflow: WorkflowRunsOptions["workflow"];
  #issues: WorkflowRunsOptions["issues"];
  #flash: WorkflowRunsOptions["flash"];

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

  /** Forgets the run on the canvas, for when another workflow opens. */
  reset() {
    this.session.reset();
    this.input = "";
  }

  /** Shows a past run on the canvas. */
  async show(runId: string) {
    try {
      this.session.show(
        await api.getRun(this.#workflow.meta.id, runId),
        this.#workflow.nodes.map((node) => node.id),
      );
    } catch (error) {
      this.#flash(`Couldn't open the run: ${(error as Error).message}`);
    }
  }

  /** What a past run started with. */
  async inputOf(runId: string): Promise<string> {
    return (await api.getRun(this.#workflow.meta.id, runId)).input;
  }

  /** Runs the workflow as it is now, with a past run's input. */
  async rerun(runId: string) {
    this.input = await this.inputOf(runId);
    this.start();
  }
}
