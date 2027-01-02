import { api } from "#lib/client/api/endpoints.ts";
import { OpenWorkflow } from "#lib/client/editor/open-workflow.svelte.ts";
import { starterWorkflow } from "#lib/client/editor/workflow-factory.ts";
import { WorkflowRuns } from "#lib/client/editor/workflow-runs.svelte.ts";
import type { Issue, RunRecord } from "#lib/common/types";
import {
  afterEach,
  expect,
  it,
  vi,
} from "vitest";

afterEach(() => vi.restoreAllMocks());

function setup(issues: Issue[] = []) {
  const messages: string[] = [];
  const workflow = new OpenWorkflow(starterWorkflow());
  const runs = new WorkflowRuns({
    workflow,
    issues: () => issues,
    flash: (text) => messages.push(text),
  });
  const start = vi.spyOn(runs.session, "start").mockResolvedValue();

  return { messages, workflow, runs, start };
}

it("doesn't start a workflow with problems, and says where they're listed", () => {
  const { runs, start, messages } = setup([{ severity: "error", message: "Add a prompt." }]);

  runs.start();

  expect(start).not.toHaveBeenCalled();
  expect(messages).toEqual(["Fix the problems listed in the side panel before running."]);
});

it("doesn't start a second run while one is going", () => {
  const { runs, start } = setup();

  runs.session.running = true;
  runs.start();

  expect(start).not.toHaveBeenCalled();
});

it("runs again with a past run's input", async () => {
  const { runs, start, workflow } = setup();

  vi.spyOn(api, "getRun").mockResolvedValue({ input: "As before" } as RunRecord);
  await runs.rerun("run-1");

  expect(api.getRun).toHaveBeenCalledWith(workflow.meta.id, "run-1");
  expect(start).toHaveBeenCalledWith(expect.objectContaining({ id: workflow.meta.id }), "As before");
});

it("says so when a past run can't be opened", async () => {
  const { runs, messages } = setup();

  vi.spyOn(api, "getRun").mockRejectedValue(new Error("It was deleted."));
  await runs.show("run-1");

  expect(messages).toEqual(["Couldn't open the run: It was deleted."]);
});
