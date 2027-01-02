// The run history database: one SQLite file (Node's built-in node:sqlite), history.sqlite in the runs
// folder (RUNS_DIR, data/runs by default; RUNS_DB names another file). Run history used to be one JSON
// file per run, in a folder per workflow; those are imported the first time the database opens, and
// their folders moved to before-sqlite/ in the runs folder, as they were.
import type { RunRecord } from "#lib/common/types";
import { dataPath } from "#lib/server/storage/data-path.ts";
import {
  chmodSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
} from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

/** The folder for run history. */
export const runsFolder = () => dataPath("RUNS_DIR", "data/runs");
const dbFile = () => path.resolve(process.env.RUNS_DB || path.join(runsFolder(), "history.sqlite"));

/** Where the old JSON history goes once it's imported. */
export const JSON_BACKUP = "before-sqlite";

const VALID_ID = /^[\w-]{1,80}$/;

/** Schema changes, in order; PRAGMA user_version says how many have been applied. */
const MIGRATIONS = [
  `CREATE TABLE runs (
     id TEXT PRIMARY KEY,
     workflow_id TEXT NOT NULL,
     workflow_name TEXT NOT NULL,
     trigger TEXT NOT NULL,
     started_at TEXT NOT NULL,
     finished_at TEXT,
     ok INTEGER,
     error TEXT,
     input TEXT NOT NULL,
     outputs TEXT NOT NULL,
     nodes TEXT NOT NULL
   );
   CREATE INDEX runs_by_workflow ON runs (workflow_id, started_at DESC, id DESC);
   CREATE INDEX runs_by_time ON runs (started_at DESC, id DESC);`,
  "ALTER TABLE runs ADD COLUMN failed_steps TEXT;",
  // The process a run is under way in, until it ends.
  "ALTER TABLE runs ADD COLUMN process_id INTEGER;",
];

let opened:
  | {
      file: string;
      db: DatabaseSync;
    }
  | undefined;

/** The open database (opened, migrated and filled from old JSON history on first use). */
export function historyDb(): DatabaseSync {
  const file = dbFile();
  if (opened?.file === file) {
    return opened.db;
  }

  opened?.db.close();
  mkdirSync(path.dirname(file), { recursive: true });

  const db = new DatabaseSync(file);

  // Past inputs and outputs are only for the file's owner. The files SQLite keeps next to it follow suit.
  chmodSync(file, 0o600);

  // Readers don't wait for writers; another process (the MCP stdio server) writing waits a moment.
  db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA synchronous = NORMAL;");
  migrate(db);
  importJsonHistory(db, runsFolder());
  opened = { file, db };

  return db;
}

/** Closes the database (for tests that change RUNS_DIR, and on shutdown). */
export function closeHistoryDb(): void {
  opened?.db.close();
  opened = undefined;
}

function migrate(db: DatabaseSync) {
  const { user_version: version } = db.prepare("PRAGMA user_version").get() as { user_version: number };
  for (let i = version; i < MIGRATIONS.length; i++) {
    db.exec("BEGIN");
    try {
      db.exec(MIGRATIONS[i]);
      db.exec(`PRAGMA user_version = ${i + 1}`);
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  }
}

/** A run's outcome as SQLite stores it: 1 or 0, or null while it hasn't finished. */
function okColumn(ok: boolean | undefined): number | null {
  if (ok === undefined) {
    return null;
  }

  return ok ? 1 : 0;
}

export const failedStepsColumn = ({ failedSteps }: RunRecord) =>
  failedSteps?.length ? JSON.stringify(failedSteps) : null;

/** Adds a run, or replaces the one with its id. */
export function insertRun(
  db: DatabaseSync,
  record: RunRecord,
  {
    ignoreExisting = false,
    processId,
  }: {
    ignoreExisting?: boolean;
    /** The process the run is under way in; left out for a run that ended. */
    processId?: number;
  } = {},
): void {
  db.prepare(
    `INSERT ${ignoreExisting ? "OR IGNORE" : "OR REPLACE"} INTO runs
       (id, workflow_id, workflow_name, trigger, started_at, finished_at, ok, error, failed_steps, input, outputs, nodes,
        process_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    record.id,
    record.workflowId,
    record.workflowName,
    record.trigger,
    record.startedAt,
    record.finishedAt ?? null,
    okColumn(record.ok),
    record.error ?? null,
    failedStepsColumn(record),
    record.input,
    JSON.stringify(record.outputs),
    JSON.stringify(record.nodes),
    processId ?? null,
  );
}

/**
 * Moves history kept the old way (data/runs/<workflow id>/<time>_<run id>.json) into the database. Each
 * workflow's folder is imported in one transaction, then moved to before-sqlite/ untouched, so nothing is
 * lost if something goes wrong. Files that can't be read stay in the moved folder.
 */
function importJsonHistory(
  db: DatabaseSync,
  runsPath: string,
) {
  let entries: import("node:fs").Dirent[];
  try {
    entries = readdirSync(runsPath, { withFileTypes: true });
  } catch {
    return;
  }

  const folders = entries.filter(
    (entry) => entry.isDirectory() && entry.name !== JSON_BACKUP && VALID_ID.test(entry.name),
  );
  let imported = 0;
  for (const folder of folders) {
    const from = path.join(runsPath, folder.name);
    const files = readdirSync(from).filter((file) => file.endsWith(".json"));

    db.exec("BEGIN");

    try {
      for (const file of files) {
        try {
          const record = JSON.parse(readFileSync(path.join(from, file), "utf8")) as RunRecord;
          if (typeof record?.id !== "string" || typeof record.startedAt !== "string") {
            continue;
          }

          insertRun(
            db,
            {
              ...record,
              workflowId: record.workflowId || folder.name,
              input: record.input ?? "",
              outputs: record.outputs ?? {},
              nodes: record.nodes ?? {},
            },
            { ignoreExisting: true },
          );

          imported++;
        } catch {
          // A damaged file stays in the backup.
        }
      }

      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    mkdirSync(path.join(runsPath, JSON_BACKUP), { recursive: true });
    renameSync(from, path.join(runsPath, JSON_BACKUP, folder.name));
  }

  if (imported) {
    console.info(
      `Moved ${imported} runs of history into ${dbFile()}; the old files are in ${path.join(runsPath, JSON_BACKUP)}.`,
    );
  }
}
