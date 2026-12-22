import { mkdir, readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { ERROR_BRANCH } from "#lib/common/branches.ts";
import type { RunEvent, RunRecord, RunSummary, RunTrigger, Workflow } from "#lib/common/types.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";

export type { RunRecord, RunSummary, RunTrigger };

/** Runs kept per workflow; older ones are deleted. */
export const MAX_RUNS_PER_WORKFLOW = 50;
/** Longer node outputs are cut in the stored record to keep history files small. */
const MAX_STORED_OUTPUT_CHARS = 50_000;

const ID = /^[\w-]{1,80}$/;

/** Where run records are kept. RUNS_DIR overrides it (the tests use a temporary folder). */
const runsDir = () => path.resolve(process.env.RUNS_DIR || "data/runs");

function dirFor(workflowId: string): string {
  if (!ID.test(workflowId)) throw new Error("Invalid workflow id");
  return path.join(runsDir(), workflowId);
}

const clip = (text: string) =>
  text.length > MAX_STORED_OUTPUT_CHARS ? `${text.slice(0, MAX_STORED_OUTPUT_CHARS)}\n… (cut for history)` : text;

/**
 * Builds a run record from the events of a run. Feed it every event, then call save() once the run ends.
 */
export function createRunRecorder(workflow: Workflow, input: string, trigger: RunTrigger) {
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

  /** The tool calls a node made so far, kept when the node finishes or fails. */
  const calls = (nodeId: string) => {
    const toolCalls = record.nodes[nodeId]?.toolCalls;
    return toolCalls?.length ? { toolCalls } : {};
  };

  return {
    record,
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
            ...(event.handled ? { branch: ERROR_BRANCH } : {}),
          };
          break;
        case "run-end":
          record.ok = event.ok;
          record.error = event.error;
          record.outputs = Object.fromEntries(Object.entries(event.outputs).map(([k, v]) => [k, clip(v)]));
          record.finishedAt = new Date().toISOString();
          break;
      }
    },
    save: () => saveRun(record),
  };
}

export async function saveRun(record: RunRecord): Promise<void> {
  const dir = dirFor(record.workflowId);
  await mkdir(dir, { recursive: true });
  // Names start with the start time, so sorting the names sorts the runs.
  const name = `${record.startedAt.replace(/[:.]/g, "-")}_${record.id}.json`;
  await writeFileWhole(path.join(dir, name), JSON.stringify(record));
  const files = (await readdir(dir)).filter((f) => f.endsWith(".json")).sort();
  await Promise.all(files.slice(0, -MAX_RUNS_PER_WORKFLOW).map((f) => rm(path.join(dir, f), { force: true })));
}

/** The workflow's runs, newest first, without node details. */
export async function listRuns(workflowId: string): Promise<RunSummary[]> {
  const dir = dirFor(workflowId);
  let files: string[];
  try {
    files = (await readdir(dir))
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
  const runs = await Promise.all(
    files.map(async (f) => {
      try {
        const {
          nodes: _n,
          outputs: _o,
          input: _i,
          ...summary
        } = JSON.parse(await readFile(path.join(dir, f), "utf8")) as RunRecord;
        return summary;
      } catch {
        return null; // A damaged record is left out rather than breaking the list.
      }
    }),
  );
  return runs.filter((r): r is RunSummary => r !== null);
}

export async function getRun(workflowId: string, runId: string): Promise<RunRecord | null> {
  if (!ID.test(runId)) return null;
  const dir = dirFor(workflowId);
  let files: string[];
  try {
    files = await readdir(dir);
  } catch {
    return null;
  }
  const file = files.find((f) => f.endsWith(`_${runId}.json`));
  return file ? (JSON.parse(await readFile(path.join(dir, file), "utf8")) as RunRecord) : null;
}

export async function deleteRuns(workflowId: string): Promise<void> {
  await rm(dirFor(workflowId), { recursive: true, force: true });
}
