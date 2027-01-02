// Runs that a crash, a power loss or a kill cut off: they're still in the history as under way when the app starts again.
import type { NodeRecord } from "#lib/common/types";
import { historyDb } from "#lib/server/storage/history-db.ts";
import type { UnfinishedRunRow } from "#lib/server/storage/types.ts";
import os from "node:os";

const INTERRUPTED = "The app stopped during this run.";

/** Whether the process a run started in still exists. Another process than this one can be the MCP server over stdio. */
function isUnderWay({
  process_id: processId,
  started_at: startedAt,
}: UnfinishedRunRow): boolean {
  const startOfSystem = Date.now() - os.uptime() * 1000;
  // This process hasn't run anything yet, and process ids are given out again after a restart of the computer.
  if (
    processId === null ||
    processId === process.pid ||
    Date.parse(startedAt) < startOfSystem
  ) {
    return false;
  }

  try {
    process.kill(processId, 0);
    return true;
  } catch (error) {
    // It exists, but belongs to another user.
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/** The steps as they were, with those that were running marked as cut off. */
function cutOff(nodes: string): string {
  const records = JSON.parse(nodes) as Record<string, NodeRecord>;
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(records).map(([id, record]) => [
        id,
        record.status === "running" ? { ...record, status: "error", error: INTERRUPTED } : record,
      ]),
    ),
  );
}

/** Marks the runs that were cut off as failed. Call it when the app starts, before anything runs. */
export function markInterruptedRuns(): void {
  const db = historyDb();
  const rows = db
    .prepare("SELECT id, process_id, started_at, nodes FROM runs WHERE ok IS NULL")
    .all() as unknown as UnfinishedRunRow[];
  const mark = db.prepare("UPDATE runs SET ok = 0, error = ?, nodes = ?, process_id = NULL WHERE id = ?");
  for (const row of rows.filter((candidate) => !isUnderWay(candidate))) {
    mark.run(INTERRUPTED, cutOff(row.nodes), row.id);
  }
}
