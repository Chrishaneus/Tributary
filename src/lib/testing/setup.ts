// Runs before every test file (setupFiles in vite.config.ts): gives it its own temporary data folder, so
// tests never read or write the developer's data/, and removes the folder afterwards. Each test file runs
// in a process of its own, so the variables need no restoring.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll } from "vitest";

const folder = mkdtempSync(path.join(tmpdir(), "tributary-test-"));

process.env.WORKFLOWS_DIR = path.join(folder, "workflows");
process.env.RUNS_DIR = path.join(folder, "runs");
process.env.FILES_DIR = path.join(folder, "files");
process.env.ACCOUNTS_FILE = path.join(folder, "accounts.json");

// These have their places in the folders above unless the developer's shell says otherwise.
delete process.env.RUNS_DB;
delete process.env.MCP_CONFIG;
delete process.env.PROVIDERS_CONFIG;

afterAll(() =>
  rmSync(folder, {
    recursive: true,
    force: true,
  }),
);
