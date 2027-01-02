import { readSqlite } from "#lib/server/nodes/database/sqlite.ts";
import { newFolder } from "#lib/testing/test-folder.ts";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

/** Counts without an end, so only stopping the process ends it. */
const ENDLESS =
  "WITH RECURSIVE numbers(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM numbers) SELECT max(n) FROM numbers";

let file = "";

beforeAll(async () => {
  file = path.join(await newFolder(), "shop.db");
  const database = new DatabaseSync(file);

  database.exec("CREATE TABLE files (id INTEGER, content BLOB); INSERT INTO files VALUES (1, x'00ff')");
  database.close();
});

const read = (
  query: string,
  {
    from = file,
    timeoutMs = 20_000,
    signal = new AbortController().signal,
  } = {},
) =>
  readSqlite(
    {
      file: from,
      query,
      params: [],
      maxRows: 10,
      timeoutMs,
    },
    signal,
  );

describe("readSqlite", () => {
  it("gives the rows, with the bytes of a BLOB as they are", async () => {
    expect(await read("SELECT * FROM files")).toEqual({ rows: [{ id: 1, content: new Uint8Array([0, 255]) }] });
  });

  it("gives SQLite's error, and says when the file isn't a database it can open", async () => {
    expect(await read("SELECT * FROM missing")).toEqual({ error: "no such table: missing" });
    expect(await read("SELECT 1", { from: `${file}.not-there` })).toEqual({ unreadable: true });
  });

  it("stops a query that takes too long, while the server goes on", async () => {
    let turns = 0;
    const turn = setInterval(() => turns++, 10);

    await expect(read(ENDLESS, { timeoutMs: 1000 })).rejects.toThrow(/longer than 1 seconds/);
    clearInterval(turn);
    expect(turns).toBeGreaterThan(20);
  });

  it("stops the query when the run is cancelled", async () => {
    await expect(read(ENDLESS, { signal: AbortSignal.timeout(300) })).rejects.toThrow(/aborted/);
  });
});
