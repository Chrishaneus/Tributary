import { MAX_DB_ROWS } from "#lib/common/constants";
import type { DatabaseConfig } from "#lib/common/types";
import type { TextResult } from "#lib/server/engine/types.ts";
import { readSqlite } from "#lib/server/nodes/database/sqlite.ts";
import { resolveInside } from "#lib/server/nodes/files/files.ts";
import {
  BlockedUrlError,
  GuardedSocket,
  type NetworkPolicy,
  requireSecret,
} from "#lib/server/security";
import pg from "pg";

/** How long a query may take, on both engines. */
const STATEMENT_TIMEOUT_MS = 30_000;

/** One parameter per line; blank lines at the end are ignored. */
export const parseParams = (text: string) =>
  text
    .replace(/\n+$/, "")
    .split("\n")
    .filter((line, i, all) => line !== "" || i < all.length - 1);

/** Postgres: run the query inside a read-only transaction that's always rolled back. */
async function queryPostgres({
  config,
  params,
  maxRows,
  signal,
  policy,
}: {
  config: DatabaseConfig;
  params: string[];
  maxRows: number;
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<Record<string, unknown>[]> {
  const connectionString = requireSecret(config.connectionSecret, "connection URL");
  if (!URL.canParse(connectionString)) {
    throw new Error(
      `SECRET_${config.connectionSecret} must be a connection URL, such as postgres://user:password@host:5432/db.`,
    );
  }

  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 10_000,
    // The same rules as HTTP nodes decide which servers may be reached.
    stream: () => new GuardedSocket(policy),
  });

  // A connection that drops also fails the query, which says why. Without a listener, this event ends the whole app.
  client.on("error", () => {});

  const stop = () => client.end().catch(() => {});

  signal.addEventListener("abort", stop, { once: true });

  let connected = false;

  try {
    await client.connect();
    connected = true;
    await client.query("BEGIN READ ONLY");
    await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);

    // Wrapping keeps at most maxRows + 1 rows from leaving the database (the extra one detects "more").
    const sql = config.query.trim().replace(/;\s*$/, "");
    // The extended protocol takes one statement only, so the query can't end the transaction and go on to
    // write; by default, pg sends a query without parameters in a way that allows several.
    const bounded: pg.QueryConfig & { queryMode: "extended" } = {
      text: `SELECT * FROM (${sql}) AS result LIMIT ${maxRows + 1}`,
      values: params,
      queryMode: "extended",
    };
    const result = await client.query<Record<string, unknown>>(bounded);

    return result.rows;
  } catch (error) {
    if (signal.aborted) {
      throw new Error("Run cancelled.", { cause: error });
    }

    if (error instanceof BlockedUrlError) {
      throw error;
    }

    throw new Error(`The database answered: ${(error as Error).message}`, { cause: error });
  } finally {
    signal.removeEventListener("abort", stop);
    // On a connection that was never made, a query can wait forever.
    if (connected) {
      await client.query("ROLLBACK").catch(() => {});
    }

    await client.end().catch(() => {});
  }
}

/** Comments before a statement, then its first word. */
const FIRST_WORD = /^(?:\s|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)*([a-z]+)/i;
/** Statements that only read. Others, such as VACUUM INTO and ATTACH, reach other files even when read-only. */
const READING_STATEMENTS = new Set(["select", "with", "values", "explain", "pragma"]);

/** SQLite: open the file read-only, so the database itself refuses any change. */
async function querySqlite({
  config,
  params,
  maxRows,
  signal,
}: {
  config: DatabaseConfig;
  params: string[];
  maxRows: number;
  signal: AbortSignal;
}): Promise<Record<string, unknown>[]> {
  const [, firstWord = ""] = FIRST_WORD.exec(config.query) ?? [];
  if (!READING_STATEMENTS.has(firstWord.toLowerCase())) {
    throw new Error("The query must start with SELECT, WITH, VALUES, EXPLAIN or PRAGMA: this node only reads.");
  }

  const file = await resolveInside(config.sqlitePath);
  const answer = await readSqlite(
    {
      file,
      query: config.query,
      params,
      maxRows,
      timeoutMs: STATEMENT_TIMEOUT_MS,
    },
    signal,
  ).catch((error) => {
    throw signal.aborted ? new Error("Run cancelled.", { cause: error }) : error;
  });
  if ("unreadable" in answer) {
    throw new Error(`Couldn't open "${config.sqlitePath}" as an SQLite database.`);
  }

  if ("error" in answer) {
    throw new Error(`The database answered: ${answer.error}`);
  }

  return answer.rows;
}

/** Runs a read-only query and outputs the rows as a JSON list. */
export async function runQuery({
  config,
  params,
  signal,
  policy,
}: {
  config: DatabaseConfig;
  params: string[];
  signal: AbortSignal;
  policy: NetworkPolicy;
}): Promise<TextResult> {
  if (!config.query.trim()) {
    throw new Error("Enter the SQL query.");
  }

  const maxRows = Math.min(Math.max(1, config.maxRows), MAX_DB_ROWS);
  const rows =
    config.engine === "postgres"
      ? await queryPostgres({
          config,
          params,
          maxRows,
          signal,
          policy,
        })
      : await querySqlite({
          config,
          params,
          maxRows,
          signal,
        });
  const truncated = rows.length > maxRows;
  const kept = rows.slice(0, maxRows);
  // bigint values (large SQLite integers, Postgres int8) aren't JSON; send them as text.
  const text = JSON.stringify(kept, (_k, value) => (typeof value === "bigint" ? value.toString() : value), 2);

  return { text, meta: { rows: kept.length, truncated } };
}
