import { mkdtempSync } from "node:fs";
import path from "node:path";

/** The test file's temporary folder, made by setup.ts and removed after the run. */
export const testFolder = path.dirname(process.env.WORKFLOWS_DIR!);

/** A new, empty folder inside the test file's own, removed with it. */
export const newFolder = () => mkdtempSync(path.join(testFolder, "folder-"));
