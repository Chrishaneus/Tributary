import { randomUUID } from "node:crypto";
import { rename, rm, writeFile } from "node:fs/promises";

/**
 * Writes a file through a temporary file and a rename, so a reader at the same moment (a scheduled run
 * loading its workflow, the history listing its runs) sees the old file or the new one, never half of
 * one. Each write has its own temporary name, so writes at the same time don't mix either.
 */
export async function writeFileWhole(
  file: string,
  text: string,
  options: { mode?: number } = {},
): Promise<void> {
  const temporaryFile = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryFile, text, options);
    await rename(temporaryFile, file);
  } catch (error) {
    await rm(temporaryFile, { force: true });
    throw error;
  }
}
