import {
  getWorkflow,
  listWorkflows,
  saveKeepingWebhook,
  saveWorkflow,
  setWebhook,
} from "#lib/server/storage/workflows.ts";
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

it("keeps a webhook's new token when the workflow is saved at the same moment", async () => {
  const workflow = { ...makeWorkflow([node("t", "trigger")], []), id: "raced" };

  await saveWorkflow(workflow);

  for (let i = 0; i < 20; i++) {
    const [changed, saved] = await Promise.all([setWebhook("raced", true), saveKeepingWebhook(workflow)]);

    expect(saved.webhook).toEqual(changed?.webhook);
    expect((await getWorkflow("raced"))?.webhook).toEqual(changed?.webhook);
  }

  const [off] = await Promise.all([setWebhook("raced", false), saveKeepingWebhook(workflow)]);

  expect(off?.webhook).toBeUndefined();
  expect((await getWorkflow("raced"))?.webhook).toBeUndefined();
});
