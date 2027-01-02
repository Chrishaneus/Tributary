// A JSON file holding entries by key (connected accounts, MCP sign-ins), readable only by its owner and
// changed one entry at a time, so two token refreshes can't lose each other's writes. Entries are encrypted in the
// desktop app, when the system has a keychain.
import { seal, unseal } from "#lib/server/storage/cipher.ts";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";
import {
  mkdir,
  readFile,
  rename,
} from "node:fs/promises";
import path from "node:path";

export class JsonMapFile<T> {
  private queue: Promise<unknown> = Promise.resolve();

  /**
   * `file` is read on each use, so a test can point it elsewhere; `what` names it in messages. `isSecret` is whether
   * entries are encrypted where that's possible.
   */
  constructor(
    private readonly file: () => string,
    private readonly what: string,
    private readonly isSecret = true,
  ) {}

  /** Every entry. One that can't be decrypted here is left out, and reported; it stays in the file. */
  async readAll(): Promise<Record<string, T>> {
    const entries = Object.entries(await this.readStored()).flatMap(([key, stored]) => {
      try {
        return [[key, unseal(stored) as T] as const];
      } catch {
        console.error(`Couldn't decrypt ${key} in the ${this.what} file, so it isn't used. Enter it again in the app.`);
        return [];
      }
    });

    return Object.fromEntries(entries);
  }

  /**
   * Every entry as it's stored. A missing file has none. A file that isn't a JSON object is moved aside (to
   * <name>.broken-<time>) and reported, so the next change doesn't write over the entries in it; any
   * other read failure, such as a permission problem, throws rather than pass for an empty file.
   */
  private async readStored(): Promise<Record<string, unknown>> {
    const file = this.file();
    let text: string;
    try {
      text = await readFile(file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return {};
      }

      throw new Error(`Couldn't read the ${this.what} file (${file}): ${(error as Error).message}`, { cause: error });
    }

    try {
      const raw: unknown = JSON.parse(text);
      if (
        typeof raw === "object" &&
        raw !== null &&
        !Array.isArray(raw)
      ) {
        return raw as Record<string, unknown>;
      }
    } catch {
      // Not JSON: moved aside below.
    }

    const aside = `${file}.broken-${new Date().toISOString().replace(/[:.]/g, "-")}`;

    await rename(file, aside);
    console.error(`The ${this.what} file wasn't valid JSON, so it was moved to ${aside} and a new one started.`);

    return {};
  }

  async get(key: string): Promise<T | undefined> {
    return (await this.readAll())[key];
  }

  /** Changes one entry (undefined removes it) and writes the file whole. Changes run one at a time. */
  update(
    key: string,
    change: (current: T | undefined) => T | undefined,
  ): Promise<void> {
    const next = this.queue.then(async () => {
      const current = (await this.readAll())[key];
      const all = await this.readStored();
      const changed = change(current);
      if (changed) {
        all[key] = changed;
      } else {
        delete all[key];
      }

      // Also those from before there was a keychain to use.
      const stored = this.isSecret
        ? Object.fromEntries(Object.entries(all).map(([key, entry]) => [key, seal(entry)]))
        : all;

      const file = this.file();

      await mkdir(path.dirname(file), { recursive: true });
      await writeFileWhole(file, JSON.stringify(stored, null, 2) + "\n");
    });

    this.queue = next.catch(() => {});
    return next;
  }
}
