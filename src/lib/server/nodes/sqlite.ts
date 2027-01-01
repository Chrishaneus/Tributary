import type { SqliteAnswer, SqliteRequest } from "#lib/server/nodes/types.ts";
import { fork } from "node:child_process";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

/** A running scripts/read-sqlite.js. */
interface Reader {
  send: (request: SqliteRequest) => void;
  /** Ends the process at once, also in the middle of a query. */
  stop: () => void;
}

interface ReaderEvents {
  onAnswer: (answer: SqliteAnswer) => void;
  onFailure: (error: Error) => void;
}

/** The process gets none of the app's environment, which holds its secrets. */
const NO_ENVIRONMENT = {};

const unexpectedEnd = () => new Error("The process that reads the database stopped unexpectedly.");

/** Starts the reader in the desktop app, whose program can't run as plain Node. */
function startInDesktopApp({
  onAnswer,
  onFailure,
}: ReaderEvents): Reader {
  const { utilityProcess } = require("electron") as typeof import("electron");
  const child = utilityProcess.fork(require.resolve("#read-sqlite"), [], {
    env: NO_ENVIRONMENT,
    serviceName: "Tributary SQLite reader",
  });
  let stopped = false;
  const end = () => child.pid && process.kill(child.pid, "SIGKILL");

  child.on("message", onAnswer);
  child.once("exit", () => onFailure(unexpectedEnd()));
  // It has no process id, and can't be ended, until it has started.
  child.once("spawn", () => stopped && end());

  return {
    send: (request) => child.postMessage(request),
    stop: () => {
      stopped = true;
      end();
    },
  };
}

function startWithNode({
  onAnswer,
  onFailure,
}: ReaderEvents): Reader {
  const child = fork(require.resolve("#read-sqlite"), {
    env: NO_ENVIRONMENT,
    execArgv: [],
    // Keeps what JSON would change, such as the bytes of a BLOB.
    serialization: "advanced",
  });

  child.on("message", (answer) => onAnswer(answer as SqliteAnswer));
  child.on("error", onFailure);
  child.once("exit", () => onFailure(unexpectedEnd()));

  return {
    send: (request) => child.send(request),
    stop: () => child.kill("SIGKILL"),
  };
}

/**
 * Runs a query on an SQLite file in a process of its own, which is ended when the query takes longer than
 * `timeoutMs` or the run is cancelled. Gives one row more than `maxRows` when there are more.
 */
export async function readSqlite(
  request: SqliteRequest,
  signal: AbortSignal,
): Promise<SqliteAnswer> {
  signal.throwIfAborted();

  const { promise, resolve, reject } = Promise.withResolvers<SqliteAnswer>();
  const start = process.versions.electron ? startInDesktopApp : startWithNode;
  const reader = start({
    onAnswer: resolve,
    onFailure: reject,
  });
  const cancel = () => reject(signal.reason);
  const timer = setTimeout(() => {
    reject(new Error(`The query took longer than ${request.timeoutMs / 1000} seconds, so it was stopped.`));
  }, request.timeoutMs);

  signal.addEventListener("abort", cancel, { once: true });

  try {
    reader.send(request);
    return await promise;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    reader.stop();
  }
}
