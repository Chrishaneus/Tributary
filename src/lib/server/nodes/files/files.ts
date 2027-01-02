import { MAX_FILE_BYTES } from "#lib/common/constants";
import type { FileConfig } from "#lib/common/types";
import type { TextResult } from "#lib/server/engine/types.ts";
import { contentBytes } from "#lib/server/nodes/files/file-content.ts";
import { dataPath } from "#lib/server/storage/data-path.ts";
import {
  appendFile,
  lstat,
  mkdir,
  readdir,
  readFile,
  realpath,
  stat,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

/** The folder File nodes work in. FILES_DIR overrides it. */
export const filesRoot = () => dataPath("FILES_DIR", "data/files");

/**
 * Resolves a path inside a folder, refusing anything that would leave it: absolute paths, "..", and symbolic
 * links that point elsewhere. `what` names the folder in messages.
 */
export async function resolveWithin(
  root: string,
  relative: string,
  what: string,
): Promise<string> {
  const cleaned = relative.trim().replace(/\\/g, "/");
  if (path.isAbsolute(cleaned) || /^[a-z]:/i.test(cleaned)) {
    throw new Error(`Use a path inside ${what}, not an absolute path.`);
  }

  if (cleaned.split("/").includes("..")) {
    throw new Error('Paths may not contain "..".');
  }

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
    throw new Error(`That path leads outside ${what}.`);
  }

  return target;
}

/** Resolves a path inside the files folder. */
export async function resolveInside(relative: string): Promise<string> {
  const root = filesRoot();

  await mkdir(root, { recursive: true });

  return resolveWithin(root, relative, "the files folder");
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

      if (info.size > MAX_FILE_BYTES) {
        throw new Error(`"${label(target)}" is larger than 5 MB.`);
      }

      return {
        text: await readFile(target, config.encoding === "base64" ? "base64" : "utf8"),
        meta: { path: label(target), bytes: info.size },
      };
    }
    case "write":
    case "append": {
      const isLine = config.action === "append" && config.encoding === "text" && !content.endsWith("\n");
      const bytes = contentBytes(isLine ? `${content}\n` : content, config.encoding);

      if (target === (await realpath(filesRoot()))) {
        throw new Error("Enter a file name.");
      }

      await mkdir(path.dirname(target), { recursive: true });

      if (config.action === "write") {
        await writeFile(target, bytes);
      } else {
        await appendFile(target, bytes);
      }

      return { text: input, meta: { path: label(target), bytes: bytes.byteLength } };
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
