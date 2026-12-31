import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { listWorkflows, saveWorkflow } from "#lib/server/storage/workflows.ts";
import { node, makeWorkflow } from "#lib/testing/workflow-builders.ts";

let temporaryFolder: string;

beforeAll(async () => {
  temporaryFolder = await mkdtemp(path.join(tmpdir(), "storage-"));
  process.env.WORKFLOWS_DIR = temporaryFolder;
});
afterAll(async () => {
  delete process.env.WORKFLOWS_DIR;
  await rm(temporaryFolder, {
    recursive: true,
    force: true,
  });
});

it("skips damaged files instead of failing the whole list", async () => {
  await saveWorkflow({
    ...makeWorkflow([node("t", "trigger")], []),
    id: "good",
  });
  await mkdir(temporaryFolder, { recursive: true });
  await writeFile(path.join(temporaryFolder, "broken.json"), "{ not json");
  await writeFile(path.join(temporaryFolder, "wrong-shape.json"), '{"hello": "world"}');

  const errors = vi.spyOn(console, "error").mockImplementation(() => {});

  const list = await listWorkflows();

  expect(list.map((workflow) => workflow.id)).toEqual(["good"]);
  expect(errors).toHaveBeenCalledTimes(2);
  errors.mockRestore();
});
