// Runs once around the whole test run (globalSetup in vite.config.ts): makes the folder that setup.ts puts
// each test file's data in, and removes it at the end, also when tests fail.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

export default function setUpRun() {
  const folder = mkdtempSync(path.join(tmpdir(), "tributary-tests-"));

  // The processes that run the test files are started with this one's environment.
  process.env.TEST_DATA_DIR = folder;

  return () =>
    rmSync(folder, {
      recursive: true,
      force: true,
    });
}
