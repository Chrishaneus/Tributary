import { statSync } from "node:fs";

/**
 * Differs once a file was changed, and is empty when there's none. The time alone isn't enough: two changes within
 * the same few milliseconds have the same one. The app's own writes make a new file each time, with its own number.
 */
export function fileVersion(file: string): string {
  const stats = statSync(file, { throwIfNoEntry: false });

  return stats ? `${file} ${stats.mtimeMs} ${stats.size} ${stats.ino}` : "";
}
