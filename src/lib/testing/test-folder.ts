import { mkdtempSync } from "node:fs";
import path from "node:path";

/** The test file's temporary folder, made and removed by setup.ts. */
export const testFolder = path.dirname(process.env.WORKFLOWS_DIR!);

/** A new, empty folder inside the test file's own, removed with it. */
export const newFolder = () => mkdtempSync(path.join(testFolder, "folder-"));
