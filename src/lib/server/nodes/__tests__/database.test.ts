import { mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { DatabaseConfig } from "#lib/common/types";

// A fake Postgres client that records what it's sent.
const sent: {
  sql: string;
  params?: unknown[];
  queryMode?: string;
}[] = [];

let rows: Record<string, unknown>[] = [];

vi.mock("pg", () => ({
  default: {
    Client: class {
      async connect() {}
      async query(
        query:
          | string
          | {
              text: string;
              values: unknown[];
              queryMode: string;
            },
      ) {
        const {
          text: sql,
          values: params,
          queryMode,
        } = typeof query === "string" ? { text: query, values: undefined, queryMode: undefined } : query;

        sent.push({
          sql,
          params,
          queryMode,
        });
        return { rows: sql.startsWith("SELECT * FROM (") ? rows : [] };
      }
      async end() {}
    },
  },
}));

const { parseParams, runQuery } = await import("#lib/server/nodes/database.ts");

const open = { blockPrivate: false, allowedHosts: [] };
const config = (patch: Partial<DatabaseConfig>): DatabaseConfig => ({
  engine: "sqlite",
  connectionSecret: "DATABASE_URL",
  sqlitePath: "shop.db",
  query: "",
  params: "",
  maxRows: 100,
  ...patch,
});

const query = (
  patch: Partial<DatabaseConfig>,
  params: string[] = [],
) =>
  runQuery({
    config: config(patch),
    params,
    signal: new AbortController().signal,
    policy: open,
  });

let temporaryFolder: string;

beforeAll(async () => {
  temporaryFolder = await mkdtemp(path.join(tmpdir(), "db-"));
  process.env.FILES_DIR = temporaryFolder;
  await mkdir(temporaryFolder, { recursive: true });

  const db = new DatabaseSync(path.join(temporaryFolder, "shop.db"));

  db.exec(`CREATE TABLE orders (id INTEGER, customer TEXT, total REAL);
    INSERT INTO orders VALUES (1, 'ann', 10.5), (2, 'bo', 3), (3, 'ann', 7);`);
  db.close();
});

afterAll(async () => {
  delete process.env.FILES_DIR;
  delete process.env.SECRET_DATABASE_URL;
  await rm(temporaryFolder, {
    recursive: true,
    force: true,
  });
});
beforeEach(() => {
  sent.length = 0;
  rows = [];
});

describe("Database node with SQLite", () => {
  it("runs a query with parameters and outputs the rows", async () => {
    const result = await query({ query: "SELECT id, total FROM orders WHERE customer = ? ORDER BY id" }, ["ann"]);

    expect(JSON.parse(result.text)).toEqual([
      { id: 1, total: 10.5 },
      { id: 3, total: 7 },
    ]);
    expect(result.meta).toEqual({
      rows: 2,
      truncated: false,
    });
  });

  it("stops at the row limit and says so", async () => {
    const result = await query({
      query: "SELECT id FROM orders",
      maxRows: 2,
    });

    expect(JSON.parse(result.text)).toHaveLength(2);
    expect(result.meta.truncated).toBe(true);
  });

  it("can't change the database", async () => {
    await expect(query({ query: "DELETE FROM orders" })).rejects.toThrow(/only reads/);
    expect(JSON.parse((await query({ query: "SELECT count(*) AS n FROM orders" })).text)).toEqual([{ n: 3 }]);
  });

  it("refuses statements that reach other files, and writes behind a WITH", async () => {
    const outside = path.join(temporaryFolder, "copy.db");

    await expect(query({ query: `VACUUM INTO '${outside}'` })).rejects.toThrow(/only reads/);
    await expect(query({ query: `/* a */ -- b\n ATTACH DATABASE '${outside}' AS other` })).rejects.toThrow(
      /only reads/,
    );
    await expect(query({ query: "WITH all_ids AS (SELECT 1) DELETE FROM orders" })).rejects.toThrow(/readonly/);
    expect(await readdir(temporaryFolder)).not.toContain("copy.db");
  });

  it("only opens files inside the files folder", async () => {
    await expect(
      query({
        sqlitePath: "../elsewhere.db",
        query: "SELECT 1",
      }),
    ).rejects.toThrow(/may not contain/);
  });
});

describe("Database node with Postgres", () => {
  it("runs the query in a read-only transaction with a timeout, limited, and rolls back", async () => {
    process.env.SECRET_DATABASE_URL = "postgres://app:pw@127.0.0.1:5432/shop";
    rows = [{ id: 1 }, { id: 2 }];
    const result = await query(
      {
        engine: "postgres",
        query: "SELECT id FROM orders WHERE customer = $1;",
        maxRows: 5,
      },
      ["ann"],
    );

    expect(sent.map((query) => query.sql)).toEqual([
      "BEGIN READ ONLY",
      "SET LOCAL statement_timeout = 30000",
      "SELECT * FROM (SELECT id FROM orders WHERE customer = $1) AS result LIMIT 6",
      "ROLLBACK",
    ]);
    expect(sent[2].params).toEqual(["ann"]);
    // One statement only: see the live test that tries to leave the transaction.
    expect(sent[2].queryMode).toBe("extended");
    expect(JSON.parse(result.text)).toEqual([{ id: 1 }, { id: 2 }]);
  });

  it("follows the network rules for the database server", async () => {
    process.env.SECRET_DATABASE_URL = "postgres://app:pw@169.254.169.254:5432/shop";
    await expect(
      query({
        engine: "postgres",
        query: "SELECT 1",
      }),
    ).rejects.toThrow(/link-local/);
    expect(sent).toEqual([]);
  });
});

it("reads one parameter per line, keeping blank lines in the middle", () => {
  expect(parseParams("ann\n\n42\n\n")).toEqual(["ann", "", "42"]);
  expect(parseParams("")).toEqual([]);
});
