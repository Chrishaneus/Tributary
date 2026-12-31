import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runFile } from "#lib/server/nodes/files.ts";
import type { FileConfig } from "#lib/common/types.ts";

let temporaryFolder: string;

beforeAll(async () => {
  temporaryFolder = await mkdtemp(path.join(tmpdir(), "files-"));
  process.env.FILES_DIR = path.join(temporaryFolder, "files");
  await mkdir(path.join(temporaryFolder, "outside"), { recursive: true });
  await writeFile(path.join(temporaryFolder, "outside", "secret.txt"), "top secret");
});
afterAll(async () => {
  delete process.env.FILES_DIR;
  await rm(temporaryFolder, {
    recursive: true,
    force: true,
  });
});

const run = (
  action: FileConfig["action"],
  filePath: string,
  content = "",
) =>
  runFile({
    config: { action, path: filePath, content },
    filePath,
    content,
    input: "the input",
  });

describe("File node", () => {
  it("writes, appends and reads files, creating folders, and passes the input on when writing", async () => {
    expect((await run("write", "reports/day.txt", "line 1")).text).toBe("the input");
    await run("append", "reports/day.txt", "\nline 2");
    await run("append", "reports/day.txt", "line 3");
    expect((await run("read", "reports/day.txt")).text).toBe("line 1\nline 2\nline 3\n");
  });

  it("lists a folder", async () => {
    const list = JSON.parse((await run("list", "")).text);

    expect(list).toEqual([
      expect.objectContaining({
        name: "reports",
        type: "folder",
        size: null,
      }),
    ]);
    const inner = JSON.parse((await run("list", "reports")).text);

    expect(inner).toEqual([
      expect.objectContaining({
        name: "day.txt",
        type: "file",
        size: 21,
      }),
    ]);
  });

  it("refuses paths that leave the files folder", async () => {
    await expect(run("read", "../outside/secret.txt")).rejects.toThrow(/may not contain/);
    await expect(run("read", path.join(temporaryFolder, "outside", "secret.txt"))).rejects.toThrow(
      /not an absolute path/,
    );
    await symlink(path.join(temporaryFolder, "outside"), path.join(temporaryFolder, "files", "escape"));
    await expect(run("read", "escape/secret.txt")).rejects.toThrow(/leads outside the files folder/);
    await expect(run("write", "escape/new.txt", "x")).rejects.toThrow(/leads outside/);
  });

  it("explains missing files and folders", async () => {
    await expect(run("read", "nope.txt")).rejects.toThrow(`There's no file "nope.txt".`);
    await expect(run("list", "nope")).rejects.toThrow(`There's no folder "nope".`);
    await expect(run("write", "", "x")).rejects.toThrow(/Enter a file name/);
  });
});
