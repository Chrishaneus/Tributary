// Runs before every test file (setupFiles in vite.config.ts): gives it its own temporary data folder, so
// tests never read or write the developer's data/. Each test file runs in a process of its own, so the
// variables need no restoring; setup-run.ts removes the folders.
import { mkdtempSync } from "node:fs";
import path from "node:path";

const folder = mkdtempSync(path.join(process.env.TEST_DATA_DIR!, "file-"));

process.env.WORKFLOWS_DIR = path.join(folder, "workflows");
process.env.RUNS_DIR = path.join(folder, "runs");
process.env.FILES_DIR = path.join(folder, "files");
process.env.REPOSITORIES_DIR = path.join(folder, "repositories");
process.env.ACCOUNTS_FILE = path.join(folder, "accounts.json");

// These have their places in the folders above unless the developer's shell says otherwise.
delete process.env.RUNS_DB;
delete process.env.MCP_CONFIG;
delete process.env.PROVIDERS_CONFIG;
delete process.env.REPOSITORIES_CONFIG;
