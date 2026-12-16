import { Cron } from "croner";
import type { Workflow } from "#lib/shared/types.ts";
import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import { createRunRecorder } from "#lib/server/storage/runs.ts";
import { parseWorkflow } from "#lib/server/workflow-schema.ts";
import { getWorkflow, listWorkflows } from "#lib/server/storage/workflows.ts";

/** One job per scheduled workflow. Kept on globalThis so a dev-server reload doesn't start duplicates. */
const jobs: Map<string, Cron> = ((globalThis as { __workflowJobs?: Map<string, Cron> }).__workflowJobs ??= new Map());

/** Starts, changes or stops a workflow's scheduled job to match its saved schedule. */
export function syncSchedule(workflow: Workflow): void {
  jobs.get(workflow.id)?.stop();
  jobs.delete(workflow.id);
  const schedule = workflow.schedule;
  if (!schedule?.enabled || !schedule.cron.trim()) return;
  try {
    const job = new Cron(schedule.cron.trim(), { protect: true, catch: true, name: `workflow:${workflow.id}` }, () =>
      runScheduled(workflow.id),
    );
    jobs.set(workflow.id, job);
  } catch (err) {
    console.error(`Schedule for "${workflow.name}" not started:`, (err as Error).message);
  }
}

export function stopSchedule(workflowId: string): void {
  jobs.get(workflowId)?.stop();
  jobs.delete(workflowId);
}

/** Runs the saved version of a workflow and records the run in its history. */
export async function runScheduled(workflowId: string): Promise<void> {
  const saved = await getWorkflow(workflowId);
  if (!saved?.schedule?.enabled) return stopSchedule(workflowId);
  const workflow = parseWorkflow(saved);
  const input = saved.schedule.input;
  const recorder = createRunRecorder(workflow, input, "schedule");
  const summary = await runToCompletion(workflow, input, new AbortController().signal, recorder.observe);
  await recorder.save();
  if (!summary.ok) console.error(`Scheduled run of "${workflow.name}" failed: ${summary.error}`);
}

/** Starts the jobs of every saved workflow with a schedule. Called once when the server starts. */
export async function startScheduler(): Promise<void> {
  for (const workflow of await listWorkflows()) syncSchedule(workflow);
  if (jobs.size) console.log(`Scheduled ${jobs.size} workflow${jobs.size === 1 ? "" : "s"}.`);
}

/** The next time a workflow's job will run, if it has one. */
export function nextScheduledRun(workflowId: string): Date | null {
  return jobs.get(workflowId)?.nextRun() ?? null;
}
