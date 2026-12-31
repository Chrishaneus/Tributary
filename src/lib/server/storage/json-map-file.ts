// A JSON file holding entries by key (connected accounts, MCP sign-ins), readable only by its owner and
// changed one entry at a time, so two token refreshes can't lose each other's writes.
import { mkdir, readFile, rename } from "node:fs/promises";
import path from "node:path";
import { writeFileWhole } from "#lib/server/storage/write-whole.ts";

export class JsonMapFile<T> {
  private queue: Promise<unknown> = Promise.resolve();

  /** `file` is read on each use, so a test can point it elsewhere; `what` names it in messages. */
  constructor(
    private readonly file: () => string,
    private readonly what: string,
  ) {}

  /**
   * Every entry. A missing file has none. A file that isn't a JSON object is moved aside (to
   * <name>.broken-<time>) and reported, so the next change doesn't write over the entries in it; any
   * other read failure, such as a permission problem, throws rather than pass for an empty file.
   */
  async readAll(): Promise<Record<string, T>> {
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
        return raw as Record<string, T>;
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
      const all = await this.readAll();
      const changed = change(all[key]);
      if (changed) {
        all[key] = changed;
      } else {
        delete all[key];
      }

      const file = this.file();

      await mkdir(path.dirname(file), { recursive: true });
      await writeFileWhole(file, JSON.stringify(all, null, 2) + "\n", { mode: 0o600 });
    });

    this.queue = next.catch(() => {});
    return next;
  }
}
