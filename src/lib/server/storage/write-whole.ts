import { randomUUID } from "node:crypto";
import {
  rename,
  rm,
  writeFile,
} from "node:fs/promises";

/**
 * Writes a file through a temporary file and a rename, so a reader at the same moment (a scheduled run
 * loading its workflow, the history listing its runs) sees the old file or the new one, never half of
 * one. Each write has its own temporary name, so writes at the same time don't mix either. Only the
 * file's owner can read it: workflows hold webhook tokens, and the other files hold keys and sign-ins.
 */
export async function writeFileWhole(
  file: string,
  text: string,
): Promise<void> {
  const temporaryFile = `${file}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporaryFile, text, { mode: 0o600 });
    await rename(temporaryFile, file);
  } catch (error) {
    await rm(temporaryFile, { force: true });
    throw error;
  }
}
