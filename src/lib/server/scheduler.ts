import { Cron } from "croner";
import type { Workflow } from "#lib/common/types.ts";
import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import { createRunRecorder } from "#lib/server/storage/runs.ts";
import { parseWorkflow } from "#lib/server/workflow-schema.ts";
import { getWorkflow, listWorkflows } from "#lib/server/storage/workflows.ts";

/** A scheduled workflow's job, and the runs of it under way (so they can be stopped). */
interface Job {
  cron: Cron;
  running: Set<AbortController>;
}

/** One job per scheduled workflow. Kept on globalThis so a dev-server reload doesn't start duplicates. */
const jobs: Map<string, Job> = ((globalThis as { __workflowSchedules?: Map<string, Job> }).__workflowSchedules ??=
  new Map());

/**
 * How long a scheduled run may take, from SCHEDULED_RUN_TIMEOUT_MINUTES; none when unset, since a run
 * can wait days for an Approval.
 */
function runTimeLimit(): number | undefined {
  const minutes = Number(process.env.SCHEDULED_RUN_TIMEOUT_MINUTES);
  return Number.isFinite(minutes) && minutes > 0 ? minutes * 60_000 : undefined;
}

/** Stops a workflow's job and any of its runs under way. */
function endJob(workflowId: string): void {
  const job = jobs.get(workflowId);
  if (!job) return;
  job.cron.stop();
  for (const run of job.running) run.abort();
  jobs.delete(workflowId);
}

/**
 * Starts, changes or stops a workflow's scheduled job to match its saved schedule. A run of the old
 * schedule that's under way is stopped.
 */
export function syncSchedule(workflow: Workflow): void {
  endJob(workflow.id);
  const schedule = workflow.schedule;
  if (!schedule?.enabled || !schedule.cron.trim()) return;

  const running = new Set<AbortController>();
  try {
    const cron = new Cron(
      schedule.cron.trim(),
      {
        name: `workflow:${workflow.id}`,
        // A tick while the last run is still going is skipped, and said so.
        protect: () =>
          console.warn(`Skipped a scheduled run of "${workflow.name}": the previous one is still running.`),
        catch: (err) => console.error(`Scheduled run of "${workflow.name}" failed:`, (err as Error).message),
      },
      async () => {
        const controller = new AbortController();
        running.add(controller);

        try {
          await runScheduled(workflow.id, controller.signal);
        } finally {
          running.delete(controller);
        }
      },
    );
    jobs.set(workflow.id, { cron, running });
  } catch (err) {
    console.error(`Schedule for "${workflow.name}" not started:`, (err as Error).message);
  }
}

/** Stops a workflow's schedule, and its run under way (when the workflow is deleted). */
export function stopSchedule(workflowId: string): void {
  endJob(workflowId);
}

/**
 * Runs the saved version of a workflow and records the run in its history. `signal` stops it (the
 * schedule changing, or the workflow being deleted); SCHEDULED_RUN_TIMEOUT_MINUTES limits how long it may
 * take. Problems are logged: a scheduled run has no one watching.
 */
export async function runScheduled(workflowId: string, signal: AbortSignal = new AbortController().signal) {
  const saved = await getWorkflow(workflowId);
  if (!saved?.schedule?.enabled) return stopSchedule(workflowId);

  const workflow = parseWorkflow(saved);
  const input = saved.schedule.input;
  const limit = runTimeLimit();
  const runSignal = limit ? AbortSignal.any([signal, AbortSignal.timeout(limit)]) : signal;
  const recorder = createRunRecorder(workflow, input, "schedule");
  const summary = await runToCompletion({ workflow, input, signal: runSignal, observe: recorder.observe });

  // A workflow deleted while its run was under way gets no history.
  if (await getWorkflow(workflowId).catch(() => null)) {
    await recorder.save().catch((err) => console.error(`Couldn't save the run of "${workflow.name}":`, err));
  }

  if (!summary.ok) console.error(`Scheduled run of "${workflow.name}" failed: ${summary.error}`);
}

/** Starts the jobs of every saved workflow with a schedule. Called once when the server starts. */
export async function startScheduler(): Promise<void> {
  for (const workflow of await listWorkflows()) syncSchedule(workflow);
  if (jobs.size) console.log(`Scheduled ${jobs.size} workflow${jobs.size === 1 ? "" : "s"}.`);
}

/** Runs a workflow's schedule now, as a tick would (for tests, and a future "run now"). */
export async function runScheduleNow(workflowId: string): Promise<void> {
  await jobs.get(workflowId)?.cron.trigger();
}

/** The next time a workflow's job will run, if it has one. */
export function nextScheduledRun(workflowId: string): Date | null {
  return jobs.get(workflowId)?.cron.nextRun() ?? null;
}
