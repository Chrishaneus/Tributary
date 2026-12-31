import type { RunTrigger, Workflow } from "#lib/common/types.ts";
import { runToCompletion, type RunSummary } from "#lib/server/engine/run-workflow.ts";
import { createRunRecorder } from "#lib/server/storage/runs.ts";
import { getWorkflow } from "#lib/server/storage/workflows.ts";

/**
 * Adds a finished run to its workflow's history. A failure is logged, not thrown: the run itself has
 * happened, and its results still matter. A workflow deleted while it ran gets no history.
 */
export async function keepRun(recorder: ReturnType<typeof createRunRecorder>): Promise<void> {
  const { workflowId, workflowName } = recorder.record;
  if (!(await getWorkflow(workflowId).catch(() => null))) return;

  await recorder.save().catch((err) => console.error(`Couldn't save the run of "${workflowName}" to history:`, err));
}

/** Runs a saved workflow to its end without streaming, and adds the run to its history. */
export async function runAndRecord({
  workflow,
  input,
  trigger,
  signal,
}: {
  workflow: Workflow;
  input: string;
  trigger: RunTrigger;
  signal: AbortSignal;
}): Promise<RunSummary> {
  const recorder = createRunRecorder(workflow, input, trigger);
  const summary = await runToCompletion({ workflow, input, signal, observe: recorder.observe });
  await keepRun(recorder);

  return summary;
}
