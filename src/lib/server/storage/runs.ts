import { ERROR_BRANCH, MAX_RUNS_PER_WORKFLOW } from "#lib/common/constants";
import type {
  RunEvent,
  RunRecord,
  RunSummary,
  RunTrigger,
  Workflow,
} from "#lib/common/types";
import {
  failedStepsColumn,
  historyDb,
  insertRun,
} from "#lib/server/storage/history-db.ts";
import type { RunSummaryRow } from "#lib/server/storage/types.ts";

export type { RunRecord, RunSummary, RunTrigger };

export { MAX_RUNS_PER_WORKFLOW };

/** How many runs to keep per workflow. */
export function keepPerWorkflow(): number {
  const limit = Number(process.env.RUNS_KEEP_PER_WORKFLOW);
  return Number.isInteger(limit) && limit > 0 ? limit : MAX_RUNS_PER_WORKFLOW;
}

/** Longer node outputs are cut in the stored record to keep history files small. */
const MAX_STORED_OUTPUT_CHARACTERS = 50_000;

const VALID_ID = /^[\w-]{1,80}$/;

function checkId(workflowId: string): void {
  if (!VALID_ID.test(workflowId)) {
    throw new Error("Invalid workflow id");
  }
}

const clip = (text: string) =>
  text.length > MAX_STORED_OUTPUT_CHARACTERS
    ? `${text.slice(0, MAX_STORED_OUTPUT_CHARACTERS)}\n… (cut for history)`
    : text;

/** The tool calls a node made so far, kept when the node finishes or fails. */
function callsOf(
  { nodes }: RunRecord,
  nodeId: string,
) {
  const toolCalls = nodes[nodeId]?.toolCalls;
  return toolCalls?.length ? { toolCalls } : {};
}

const outcomeOf = ({
  ok,
  error,
  outputs,
}: Extract<RunEvent, { type: "run-end" }>) => ({
  ok,
  error,
  outputs: Object.fromEntries(Object.entries(outputs).map(([key, value]) => [key, clip(value)])),
  finishedAt: new Date().toISOString(),
});

/**
 * Builds a run record from the events of a run. Call start(), feed it every event, then call save() once the run ends.
 */
export function createRunRecorder(
  workflow: Workflow,
  input: string,
  trigger: RunTrigger,
) {
  const record: RunRecord = {
    id: crypto.randomUUID(),
    workflowId: workflow.id,
    workflowName: workflow.name,
    trigger,
    startedAt: new Date().toISOString(),
    input: clip(input),
    outputs: {},
    nodes: {},
  };

  const calls = (nodeId: string) => callsOf(record, nodeId);

  /** Notes that the run went on without a step's result, or `part` of it. */
  const wentOnWithout = (
    nodeId: string,
    part = "",
  ) => {
    const name = workflow.nodes.find((node) => node.id === nodeId)?.data.label ?? nodeId;

    record.failedSteps = [...(record.failedSteps ?? []), name + part];
  };

  return {
    record,
    /** Adds the run to the history as one under way, so a crash or power loss leaves a trace of it. */
    start() {
      checkId(workflow.id);
      insertRun(historyDb(), record, { processId: process.pid });
    },
    observe(event: RunEvent) {
      switch (event.type) {
        case "node-start":
          record.nodes[event.nodeId] = { status: "running", input: event.input };
          break;
        case "node-tool-call": {
          const node = (record.nodes[event.nodeId] ??= { status: "running" });

          node.toolCalls = [...(node.toolCalls ?? []), event.call];
          break;
        }
        case "node-end":
          record.nodes[event.nodeId] = {
            status: "success",
            input: record.nodes[event.nodeId]?.input,
            ...calls(event.nodeId),
            output: clip(event.output),
            meta: event.meta,
            ...(event.branch ? { branch: event.branch } : {}),
          };
          if (event.meta?.failedItems) {
            wentOnWithout(event.nodeId, ` (${event.meta.failedItems} of ${event.meta.items} items)`);
          }

          break;
        case "node-skip":
          record.nodes[event.nodeId] = { status: "skipped" };
          break;
        case "node-error":
          record.nodes[event.nodeId] = {
            status: "error",
            input: record.nodes[event.nodeId]?.input,
            ...calls(event.nodeId),
            error: event.error,
            ...(event.handled && !event.wentOn ? { branch: ERROR_BRANCH } : {}),
            ...(event.wentOn ? { wentOn: true } : {}),
          };
          if (event.wentOn) {
            wentOnWithout(event.nodeId);
          }

          break;
        case "run-end":
          Object.assign(record, outcomeOf(event));
          break;
      }

      if (event.type === "node-end" || event.type === "node-error") {
        saveProgress(record);
      }
    },
    save: () => saveRun(record),
    /** Takes out what start() added, for a workflow that was deleted during the run. */
    forget: () => historyDb().prepare("DELETE FROM runs WHERE id = ?").run(record.id),
  };
}

/** Notes what a run under way has done so far. Nothing happens when start() didn't add it, or it's been deleted. */
function saveProgress(record: RunRecord): void {
  try {
    historyDb()
      .prepare("UPDATE runs SET nodes = ?, failed_steps = ? WHERE id = ? AND process_id = ?")
      .run(JSON.stringify(record.nodes), failedStepsColumn(record), record.id, process.pid);
  } catch {
    // The run matters more than its history; saving it at the end says what's wrong.
  }
}

/**
 * Saves a finished run, then deletes the workflow's runs beyond the newest keepPerWorkflow(). The newest are those
 * that ended last: a run that waited long for an approval is kept, however many started after it.
 */
export async function saveRun(record: RunRecord): Promise<void> {
  checkId(record.workflowId);
  const db = historyDb();

  db.exec("BEGIN");

  try {
    insertRun(db, record);
    db.prepare(
      `DELETE FROM runs WHERE workflow_id = ? AND ok IS NOT NULL AND id NOT IN
         (SELECT id FROM runs WHERE workflow_id = ? AND ok IS NOT NULL
          ORDER BY COALESCE(finished_at, started_at) DESC, started_at DESC, id DESC LIMIT ?)`,
    ).run(record.workflowId, record.workflowId, keepPerWorkflow());
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

const toSummary = (row: RunSummaryRow): RunSummary => ({
  id: row.id,
  workflowId: row.workflow_id,
  workflowName: row.workflow_name,
  trigger: row.trigger as RunTrigger,
  startedAt: row.started_at,
  ...(row.finished_at !== null ? { finishedAt: row.finished_at } : {}),
  ...(row.ok !== null ? { ok: row.ok === 1 } : {}),
  ...(row.error !== null ? { error: row.error } : {}),
  ...(row.failed_steps !== null ? { failedSteps: JSON.parse(row.failed_steps) as string[] } : {}),
});

const SUMMARY_COLUMNS = "id, workflow_id, workflow_name, trigger, started_at, finished_at, ok, error, failed_steps";

/** The workflow's runs, newest first, without node details. */
export async function listRuns(workflowId: string): Promise<RunSummary[]> {
  checkId(workflowId);
  const rows = historyDb()
    .prepare(`SELECT ${SUMMARY_COLUMNS} FROM runs WHERE workflow_id = ? ORDER BY started_at DESC, id DESC`)
    .all(workflowId) as unknown as RunSummaryRow[];

  return rows.map(toSummary);
}

/** A run with its node details, or null. */
export async function getRun(
  workflowId: string,
  runId: string,
): Promise<RunRecord | null> {
  if (!VALID_ID.test(runId)) {
    return null;
  }

  checkId(workflowId);
  const row = historyDb()
    .prepare(`SELECT ${SUMMARY_COLUMNS}, input, outputs, nodes FROM runs WHERE workflow_id = ? AND id = ?`)
    .get(workflowId, runId) as unknown as
    | (RunSummaryRow & {
        input: string;
        outputs: string;
        nodes: string;
      })
    | undefined;
  if (!row) {
    return null;
  }

  return { ...toSummary(row), input: row.input, outputs: JSON.parse(row.outputs), nodes: JSON.parse(row.nodes) };
}

/** Deletes a workflow's history (when the workflow is deleted). */
export async function deleteRuns(workflowId: string): Promise<void> {
  checkId(workflowId);
  historyDb().prepare("DELETE FROM runs WHERE workflow_id = ?").run(workflowId);
}
