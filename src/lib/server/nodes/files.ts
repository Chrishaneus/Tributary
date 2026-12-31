import type { TextResult } from "#lib/server/engine/types.ts";
import { appendFile, lstat, mkdir, readdir, readFile, realpath, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { FileConfig } from "#lib/common/types";
import { dataPath } from "#lib/server/storage/data-path.ts";

const MAX_BYTES = 5 * 1024 * 1024;

/** The folder File nodes work in. FILES_DIR overrides it. */
export const filesRoot = () => dataPath("FILES_DIR", "data/files");

/**
 * Resolves a path inside the files folder, refusing anything that would leave it: absolute paths, "..",
 * and symbolic links that point elsewhere.
 */
export async function resolveInside(relative: string): Promise<string> {
  const cleaned = relative.trim().replace(/\\/g, "/");
  if (path.isAbsolute(cleaned) || /^[a-z]:/i.test(cleaned)) {
    throw new Error("Use a path inside the files folder, not an absolute path.");
  }

  if (cleaned.split("/").includes("..")) {
    throw new Error('Paths may not contain "..".');
  }

  const root = filesRoot();

  await mkdir(root, { recursive: true });

  const realRoot = await realpath(root);
  const target = path.resolve(realRoot, cleaned || ".");

  // Check the deepest part of the path that exists, so links can't lead outside.
  let existing = target;
  for (;;) {
    try {
      await lstat(existing);
      break;
    } catch {
      existing = path.dirname(existing);
    }
  }

  const real = await realpath(existing);
  if (real !== realRoot && !real.startsWith(realRoot + path.sep)) {
    throw new Error("That path leads outside the files folder.");
  }

  return target;
}

const label = (target: string) => path.relative(filesRoot(), target) || ".";

/** Reads, writes, appends to or lists files in the files folder. */
export async function runFile({
  config,
  filePath,
  content,
  input,
}: {
  config: FileConfig;
  filePath: string;
  content: string;
  input: string;
}): Promise<TextResult> {
  const target = await resolveInside(filePath);
  switch (config.action) {
    case "read": {
      const info = await stat(target).catch(() => null);
      if (!info?.isFile()) {
        throw new Error(`There's no file "${label(target)}".`);
      }

      if (info.size > MAX_BYTES) {
        throw new Error(`"${label(target)}" is larger than 5 MB.`);
      }

      return { text: await readFile(target, "utf8"), meta: { path: label(target), bytes: info.size } };
    }
    case "write":
    case "append": {
      const bytes = Buffer.byteLength(content);
      if (bytes > MAX_BYTES) {
        throw new Error("The content is larger than 5 MB.");
      }

      if (target === (await realpath(filesRoot()))) {
        throw new Error("Enter a file name.");
      }

      await mkdir(path.dirname(target), { recursive: true });

      if (config.action === "write") {
        await writeFile(target, content);
      } else {
        await appendFile(target, content.endsWith("\n") ? content : `${content}\n`);
      }

      return { text: input, meta: { path: label(target), bytes } };
    }
    case "list": {
      const info = await stat(target).catch(() => null);
      if (!info?.isDirectory()) {
        throw new Error(`There's no folder "${label(target)}".`);
      }

      const entries = await readdir(target, { withFileTypes: true });
      const items = await Promise.all(
        entries
          .filter((entry) => entry.isFile() || entry.isDirectory())
          .map(async (entry) => {
            const details = await stat(path.join(target, entry.name));
            return {
              name: entry.name,
              type: entry.isDirectory() ? "folder" : "file",
              size: entry.isDirectory() ? null : details.size,
              modified: details.mtime.toISOString(),
            };
          }),
      );

      items.sort((first, second) => first.name.localeCompare(second.name));
      return { text: JSON.stringify(items, null, 2), meta: { path: label(target), entries: items.length } };
    }
  }
}
