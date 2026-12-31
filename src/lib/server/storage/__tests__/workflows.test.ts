import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { listWorkflows, saveWorkflow } from "#lib/server/storage/workflows.ts";
import { node, makeWorkflow } from "#lib/testing/workflow-builders.ts";

let tempFolder: string;
beforeAll(async () => {
  tempFolder = await mkdtemp(path.join(tmpdir(), "storage-"));
  process.env.WORKFLOWS_DIR = tempFolder;
});
afterAll(async () => {
  delete process.env.WORKFLOWS_DIR;
  await rm(tempFolder, { recursive: true, force: true });
});

it("skips damaged files instead of failing the whole list", async () => {
  await saveWorkflow({ ...makeWorkflow([node("t", "trigger")], []), id: "good" });
  await mkdir(tempFolder, { recursive: true });
  await writeFile(path.join(tempFolder, "broken.json"), "{ not json");
  await writeFile(path.join(tempFolder, "wrong-shape.json"), '{"hello": "world"}');

  const errors = vi.spyOn(console, "error").mockImplementation(() => {});

  const list = await listWorkflows();

  expect(list.map((w) => w.id)).toEqual(["good"]);
  expect(errors).toHaveBeenCalledTimes(2);
  errors.mockRestore();
});
