import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import type { RunSummary, RecordedRun } from "#lib/server/engine/types.ts";
import { createRunRecorder } from "#lib/server/storage/runs.ts";
import { getWorkflow } from "#lib/server/storage/workflows.ts";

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

const isSaved = async (workflowId: string) => Boolean(await getWorkflow(workflowId).catch(() => null));

/** Adds a run that's about to start to its workflow's history. A failure is logged, not thrown, as in keepRun. */
export async function startRecord(recorder: ReturnType<typeof createRunRecorder>): Promise<void> {
  const { workflowId, workflowName } = recorder.record;
  if (!(await isSaved(workflowId))) {
    return;
  }

  try {
    recorder.start();
  } catch (error) {
    console.error(`Couldn't add the run of "${workflowName}" to history:`, error);
  }
}

/**
 * Adds a finished run to its workflow's history. A failure is logged, not thrown: the run itself has
 * happened, and its results still matter. A workflow deleted while it ran gets no history.
 */
export async function keepRun(recorder: ReturnType<typeof createRunRecorder>): Promise<void> {
  const { workflowId, workflowName } = recorder.record;
  try {
    await ((await isSaved(workflowId)) ? recorder.save() : recorder.forget());
  } catch (error) {
    console.error(`Couldn't save the run of "${workflowName}" to history:`, error);
  }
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

  await startRecord(recorder);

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
