import type { TextResult } from "#lib/server/engine/types.ts";
import { DatabaseSync } from "node:sqlite";
import pg from "pg";
import type { DatabaseConfig } from "#lib/common/types.ts";
import { MAX_DB_ROWS } from "#lib/common/constants/limits.ts";
import { resolveInside } from "#lib/server/nodes/files.ts";
import { assertAllowed } from "#lib/server/security/network-guard.ts";
import type { NetworkPolicy } from "#lib/server/security/types.ts";
import { requireSecret } from "#lib/server/security/secrets.ts";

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
  let host: string;
  try {
    host = new URL(connectionString).hostname;
  } catch {
    throw new Error(
      `SECRET_${config.connectionSecret} must be a connection URL, such as postgres://user:password@host:5432/db.`,
    );
  }

  await assertAllowed(new URL(`https://${host || "localhost"}`), policy);

  const client = new pg.Client({
    connectionString,
    connectionTimeoutMillis: 10_000,
  });
  const stop = () => client.end().catch(() => {});

  signal.addEventListener("abort", stop, { once: true });

  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");
    await client.query(`SET LOCAL statement_timeout = ${STATEMENT_TIMEOUT_MS}`);

    // Wrapping keeps at most maxRows + 1 rows from leaving the database (the extra one detects "more").
    const sql = config.query.trim().replace(/;\s*$/, "");
    const result = await client.query(`SELECT * FROM (${sql}) AS result LIMIT ${maxRows + 1}`, params);

    return result.rows;
  } catch (error) {
    if (signal.aborted) {
      throw new Error("Run cancelled.", { cause: error });
    }

    throw new Error(`The database answered: ${(error as Error).message}`, { cause: error });
  } finally {
    signal.removeEventListener("abort", stop);
    await client.query("ROLLBACK").catch(() => {});
    await client.end().catch(() => {});
  }
}

/** SQLite: open the file read-only, so the database itself refuses any change. */
async function querySqlite(
  config: DatabaseConfig,
  params: string[],
  maxRows: number,
): Promise<Record<string, unknown>[]> {
  const file = await resolveInside(config.sqlitePath);
  let db: DatabaseSync;
  try {
    db = new DatabaseSync(file, { readOnly: true });
  } catch (error) {
    throw new Error(`Couldn't open "${config.sqlitePath}" as an SQLite database.`, { cause: error });
  }

  try {
    const rows: Record<string, unknown>[] = [];
    for (const row of db.prepare(config.query).iterate(...params)) {
      rows.push({ ...(row as Record<string, unknown>) });
      if (rows.length > maxRows) {
        break;
      }
    }

    return rows;
  } catch (error) {
    throw new Error(`The database answered: ${(error as Error).message}`, { cause: error });
  } finally {
    db.close();
  }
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
      : await querySqlite(config, params, maxRows);
  const truncated = rows.length > maxRows;
  const kept = rows.slice(0, maxRows);
  // bigint values (large SQLite integers, Postgres int8) aren't JSON; send them as text.
  const text = JSON.stringify(kept, (_k, value) => (typeof value === "bigint" ? value.toString() : value), 2);

  return { text, meta: { rows: kept.length, truncated } };
}
