// Runs a Database node on an SQLite file through the app's API, for the suites that check what's packaged: the
// query runs in a process of its own, started from a file that the package has to contain.
import type { Page } from "@playwright/test";

/** Makes the sample database, as a script for Node that gets the file's path as its last argument. */
export const CREATE_SAMPLE = `
  const { DatabaseSync } = require("node:sqlite");
  const database = new DatabaseSync(process.argv.at(-1));
  database.exec("CREATE TABLE fruit (name TEXT); INSERT INTO fruit VALUES ('apple'), ('pear')");
  database.close();
`;

/** Reads the sample database, saved as `file` in the app's files folder, and gives all events of the run. */
export const runDatabaseNode = (
  page: Page,
  file: string,
): Promise<string> =>
  page.evaluate(async (sqlitePath) => {
    const config = {
      engine: "sqlite",
      sqlitePath,
      query: "SELECT group_concat(name, '+') AS names FROM fruit",
    };
    const position = { x: 0, y: 0 };
    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        workflow: {
          id: "database-run",
          name: "Database run",
          nodes: [
            { id: "start", type: "workflow", position, data: { kind: "trigger", label: "Start", config: {} } },
            { id: "read", type: "workflow", position, data: { kind: "database", label: "Read", config } },
          ],
          edges: [{ id: "start-read", source: "start", target: "read" }],
        },
        input: "",
      }),
    });

    return response.text();
  }, file);
