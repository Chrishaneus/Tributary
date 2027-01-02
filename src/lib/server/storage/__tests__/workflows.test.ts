import { listWorkflows, saveWorkflow } from "#lib/server/storage/workflows.ts";
import { node, makeWorkflow } from "#lib/testing/workflow-builders.ts";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  expect,
  it,
  vi,
} from "vitest";

it("skips damaged files instead of failing the whole list", async () => {
  await saveWorkflow({
    ...makeWorkflow([node("t", "trigger")], []),
    id: "good",
  });
  await mkdir(process.env.WORKFLOWS_DIR!, { recursive: true });
  await writeFile(path.join(process.env.WORKFLOWS_DIR!, "broken.json"), "{ not json");
  await writeFile(path.join(process.env.WORKFLOWS_DIR!, "wrong-shape.json"), '{"hello": "world"}');

  const errors = vi.spyOn(console, "error").mockImplementation(() => {});

  const list = await listWorkflows();

  expect(list.map((workflow) => workflow.id)).toEqual(["good"]);
  expect(errors).toHaveBeenCalledTimes(2);
  errors.mockRestore();
});
