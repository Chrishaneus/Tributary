import type { MessageSource, RunTrigger, Workflow } from "#lib/common/types";
import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import type { RunSummary } from "#lib/server/engine/types.ts";
import { createRunRecorder } from "#lib/server/storage/runs.ts";
import { getWorkflow } from "#lib/server/storage/workflows.ts";

interface RecordedRun {
  workflow: Workflow;
  input: string;
  trigger: RunTrigger;
  /** The message that started it, for the trigger "message". */
  message?: MessageSource;
  signal: AbortSignal;
}

/** The runs under way whose history is still to be written. */
const underWay = new Set<Promise<unknown>>();

/** Counts a run as under way until `run` settles, so the server doesn't stop before its history is written. */
export async function trackRun<T>(run: Promise<T>): Promise<T> {
  underWay.add(run);
  try {
    return await run;
  } finally {
    underWay.delete(run);
  }
}

/** Resolves once every run under way has ended and reached its history. */
export async function runsSettled(): Promise<void> {
  await Promise.allSettled(underWay);
}

/**
 * Adds a finished run to its workflow's history. A failure is logged, not thrown: the run itself has
 * happened, and its results still matter. A workflow deleted while it ran gets no history.
 */
export async function keepRun(recorder: ReturnType<typeof createRunRecorder>): Promise<void> {
  const { workflowId, workflowName } = recorder.record;
  if (!(await getWorkflow(workflowId).catch(() => null))) {
    return;
  }

  await recorder
    .save()
    .catch((error) => console.error(`Couldn't save the run of "${workflowName}" to history:`, error));
}

/** Runs a saved workflow to its end without streaming, and adds the run to its history. */
export function runAndRecord(options: RecordedRun): Promise<RunSummary> {
  return trackRun(runThenKeep(options));
}

async function runThenKeep({
  workflow,
  input,
  trigger,
  message,
  signal,
}: RecordedRun): Promise<RunSummary> {
  const recorder = createRunRecorder(workflow, input, trigger);
  const summary = await runToCompletion({
    workflow,
    input,
    message,
    signal,
    observe: recorder.observe,
  });

  await keepRun(recorder);

  return summary;
}
