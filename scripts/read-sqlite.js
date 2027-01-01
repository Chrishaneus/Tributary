// Runs one query of a Database node on an SQLite file, in a process of its own (started by
// src/lib/server/nodes/database/sqlite.ts). SQLite can't be interrupted from JavaScript, so a slow query is stopped by
// ending this process; the app's server goes on meanwhile. Nothing but Node's own modules is used here.
import { DatabaseSync } from "node:sqlite";
import { Worker } from "node:worker_threads";

/** @typedef {import("../src/lib/server/nodes/database/types.ts").SqliteRequest} SqliteRequest */
/** @typedef {import("../src/lib/server/nodes/database/types.ts").SqliteAnswer} SqliteAnswer */

/** How much longer than the time limit this process lives when the server isn't there to end it. */
const GRACE_MS = 5000;

/** In the desktop app, the connection to the server that started this process. */
const { parentPort } = /** @type {{ parentPort?: import("electron").ParentPort }} */ (/** @type {unknown} */ (process));

/** @param {SqliteAnswer} answer */
function reply(answer) {
  if (parentPort) {
    parentPort.postMessage(answer);
  } else {
    process.send?.(answer);
  }
}

/**
 * The rows of a query, and one more than `maxRows` when there are more.
 * @param {SqliteRequest} request
 * @returns {SqliteAnswer}
 */
function read({
  file,
  query,
  params,
  maxRows,
}) {
  let database;
  try {
    database = new DatabaseSync(file, { readOnly: true });
  } catch {
    return { unreadable: true };
  }

  try {
    const rows = [];
    for (const row of database.prepare(query).iterate(...params)) {
      rows.push({ ...row });
      if (rows.length > maxRows) {
        break;
      }
    }

    return { rows };
  } catch (error) {
    return { error: /** @type {Error} */ (error).message };
  } finally {
    database.close();
  }
}

/** @param {SqliteRequest} request */
function answer(request) {
  // A thread of its own, since the query keeps this one busy.
  new Worker('setTimeout(() => process.kill(process.pid, "SIGKILL"), require("node:worker_threads").workerData)', {
    eval: true,
    workerData: request.timeoutMs + GRACE_MS,
  }).unref();
  reply(read(request));
}

if (parentPort) {
  parentPort.once("message", ({ data }) => answer(data));
} else {
  process.once("message", (request) => answer(/** @type {SqliteRequest} */ (request)));
}
