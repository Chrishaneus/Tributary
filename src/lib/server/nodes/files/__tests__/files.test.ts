import type { FileConfig } from "#lib/common/types";
import { runFile } from "#lib/server/nodes/files/files.ts";
import { testFolder } from "#lib/testing/test-folder.ts";
import {
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";
import {
  beforeAll,
  describe,
  expect,
  it,
} from "vitest";

beforeAll(async () => {
  await mkdir(path.join(testFolder, "outside"), { recursive: true });
  await writeFile(path.join(testFolder, "outside", "secret.txt"), "top secret");
});

const run = (
  action: FileConfig["action"],
  filePath: string,
  content = "",
  encoding: FileConfig["encoding"] = "text",
) =>
  runFile({
    config: { action, path: filePath, content, encoding },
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

  it("passes any file on as base64, and writes one from it", async () => {
    const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff]);
    const base64 = bytes.toString("base64");
    const onDisk = path.join(testFolder, "files", "pictures", "dot.png");
    const written = await run("write", "pictures/dot.png", `data:image/png;base64,${base64}\n`, "base64");

    expect(written.meta.bytes).toBe(6);
    expect(await readFile(onDisk)).toEqual(bytes);
    expect((await run("read", "pictures/dot.png", "", "base64")).text).toBe(base64);

    // Adding to the end adds no line break, which would damage the file.
    await run("append", "pictures/dot.png", "AQ==", "base64");
    expect(await readFile(onDisk)).toEqual(Buffer.from([...bytes, 1]));
    await rm(path.dirname(onDisk), { recursive: true });

    await expect(run("write", "x.png", "not base64!", "base64")).rejects.toThrow("The content isn't base64.");
    await expect(run("write", "x.bin", "A".repeat(7_100_000), "base64")).rejects.toThrow("larger than 5 MB");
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
    await expect(run("read", path.join(testFolder, "outside", "secret.txt"))).rejects.toThrow(/not an absolute path/);
    await symlink(path.join(testFolder, "outside"), path.join(testFolder, "files", "escape"));
    await expect(run("read", "escape/secret.txt")).rejects.toThrow(/leads outside the files folder/);
    await expect(run("write", "escape/new.txt", "x")).rejects.toThrow(/leads outside/);
  });

  it("explains missing files and folders", async () => {
    await expect(run("read", "nope.txt")).rejects.toThrow(`There's no file "nope.txt".`);
    await expect(run("list", "nope")).rejects.toThrow(`There's no folder "nope".`);
    await expect(run("write", "", "x")).rejects.toThrow(/Enter a file name/);
  });
});
