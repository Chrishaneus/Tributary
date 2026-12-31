import type { MenuEntry } from "#lib/client/editor/menu/types.ts";

/** Joins groups of entries with separators, leaving out empty groups. */
export function groups(...parts: MenuEntry[][]): MenuEntry[] {
  return parts
    .filter((part) => part.length > 0)
    .flatMap((part, i) => (i === 0 ? part : [{ type: "separator" as const }, ...part]));
}

/** "1 node", "3 nodes". */
export const count = (
  number: number,
  word: string,
) => `${number} ${word}${number === 1 ? "" : "s"}`;

/** The shortcut text for this platform: Cmd on a Mac, Ctrl elsewhere. */
export function shortcut(keys: string): string {
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  return mac ? keys.replace("Ctrl+", "⌘") : keys;
}
