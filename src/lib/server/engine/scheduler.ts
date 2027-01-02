import type { Workflow } from "#lib/common/types";
import { runAndRecord } from "#lib/server/engine/run-and-record.ts";
import { automaticRunSignal } from "#lib/server/engine/run-time-limit.ts";
import type { ScheduledJob } from "#lib/server/engine/types.ts";
import { loadSavedWorkflow } from "#lib/server/storage/load-workflow.ts";
import { getWorkflow, listWorkflows } from "#lib/server/storage/workflows.ts";
import { Cron } from "croner";

/** One job per scheduled workflow. Kept on globalThis so a dev-server reload doesn't start duplicates. */
const jobs: Map<string, ScheduledJob> = ((
  globalThis as { __workflowSchedules?: Map<string, ScheduledJob> }
).__workflowSchedules ??= new Map());

/** Stops a workflow's job and any of its runs under way. */
function endJob(workflowId: string): void {
  const job = jobs.get(workflowId);
  if (!job) {
    return;
  }

  job.cron.stop();
  for (const run of job.running) {
    run.abort();
  }

  jobs.delete(workflowId);
}

/**
 * Starts, changes or stops a workflow's scheduled job to match its saved schedule. When that changed, a run of the
 * old schedule that's under way is stopped. Otherwise it goes on: the next one uses the workflow as it's saved then.
 */
export function syncSchedule(workflow: Workflow): void {
  const schedule = workflow.schedule;
  if (!schedule?.enabled || !schedule.cron.trim()) {
    return endJob(workflow.id);
  }

  const wanted = JSON.stringify([schedule.cron.trim(), schedule.input]);
  const current = jobs.get(workflow.id);
  if (current?.schedule === wanted) {
    current.name = workflow.name;
    return;
  }

  endJob(workflow.id);

  const running = new Set<AbortController>();
  const name = () => jobs.get(workflow.id)?.name ?? workflow.name;

  try {
    const cron = new Cron(
      schedule.cron.trim(),
      {
        name: `workflow:${workflow.id}`,
        // A tick while the last run is still going is skipped, and said so.
        protect: () => console.warn(`Skipped a scheduled run of "${name()}": the previous one is still running.`),
        catch: (error) => console.error(`Scheduled run of "${name()}" failed:`, (error as Error).message),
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
    jobs.set(workflow.id, {
      cron,
      name: workflow.name,
      schedule: wanted,
      running,
    });
  } catch (error) {
    console.error(`Schedule for "${workflow.name}" not started:`, (error as Error).message);
  }
}

/** Stops a workflow's schedule, and its run under way (when the workflow is deleted). */
export function stopSchedule(workflowId: string): void {
  endJob(workflowId);
}

/** Stops every schedule and its run under way (when the server stops). */
export function stopAllSchedules(): void {
  for (const workflowId of [...jobs.keys()]) {
    endJob(workflowId);
  }
}

/**
 * Runs the saved version of a workflow and records the run in its history. `signal` stops it (the
 * schedule changing, or the workflow being deleted); SCHEDULED_RUN_TIMEOUT_MINUTES limits how long it may
 * take. Problems are logged: a scheduled run has no one watching.
 */
export async function runScheduled(
  workflowId: string,
  signal: AbortSignal = new AbortController().signal,
) {
  const saved = await getWorkflow(workflowId);
  if (!saved?.schedule?.enabled) {
    return stopSchedule(workflowId);
  }

  const workflow = await loadSavedWorkflow(workflowId);
  const input = saved.schedule.input;
  const summary = await runAndRecord({
    workflow,
    input,
    trigger: "schedule",
    signal: automaticRunSignal(signal),
  });
  if (!summary.ok) {
    console.error(`Scheduled run of "${workflow.name}" failed: ${summary.error}`);
  }
}

/** Starts the jobs of every saved workflow with a schedule. Called once when the server starts. */
export async function startScheduler(): Promise<void> {
  for (const workflow of await listWorkflows()) {
    syncSchedule(workflow);
  }

  if (jobs.size) {
    console.log(`Scheduled ${jobs.size} workflow${jobs.size === 1 ? "" : "s"}.`);
  }
}

/** Runs a workflow's schedule now, as a tick would (for tests, and a future "run now"). */
export async function runScheduleNow(workflowId: string): Promise<void> {
  await jobs.get(workflowId)?.cron.trigger();
}

/** The next time a workflow's job will run, if it has one. */
export function nextScheduledRun(workflowId: string): Date | null {
  return jobs.get(workflowId)?.cron.nextRun() ?? null;
}
