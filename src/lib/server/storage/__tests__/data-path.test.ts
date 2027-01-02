import { accountsFile } from "#lib/server/accounts";
import { configPath } from "#lib/server/mcp/config.ts";
import { filesRoot } from "#lib/server/nodes/files/files.ts";
import { providersPath } from "#lib/server/providers/store.ts";
import { dataPath } from "#lib/server/storage/data-path.ts";
import { historyDb, runsFolder } from "#lib/server/storage/history-db.ts";
import { listWorkflows } from "#lib/server/storage/workflows.ts";
import { testFolder } from "#lib/testing/test-folder.ts";
import path from "node:path";
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

afterEach(() => vi.unstubAllEnvs());

describe("where the app's data is", () => {
  it("is what the variable says, or the place in data/", () => {
    vi.stubEnv("FILES_DIR", "somewhere/files");
    expect(dataPath("FILES_DIR", "data/files")).toBe(path.resolve("somewhere/files"));

    vi.stubEnv("FILES_DIR", "");
    vi.stubEnv("VITEST", "");
    expect(dataPath("FILES_DIR", "data/files")).toBe(path.resolve("data/files"));
  });

  it("is in the test's temporary folder", () => {
    for (const place of [accountsFile(), configPath(), filesRoot(), providersPath(), runsFolder()]) {
      expect(path.dirname(place)).toBe(testFolder);
    }
  });

  it("is never data/ in a test", async () => {
    for (const variable of ["WORKFLOWS_DIR", "RUNS_DIR", "FILES_DIR", "ACCOUNTS_FILE"]) {
      vi.stubEnv(variable, "");
    }

    const refused = /A test would have used data\//;

    await expect(listWorkflows()).rejects.toThrow(refused);
    for (const place of [accountsFile, configPath, filesRoot, historyDb, providersPath]) {
      expect(place).toThrow(refused);
    }
  });
});
