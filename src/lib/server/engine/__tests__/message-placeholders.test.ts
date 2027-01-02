import { runToCompletion } from "#lib/server/engine/run-workflow.ts";
import { saveWorkflow } from "#lib/server/storage/workflows.ts";
import {
  edge,
  makeWorkflow,
  node,
} from "#lib/testing/workflow-builders.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const TEMPLATE = "{{message.from}} in {{ message.chat }} ({{message.id}}): {{input}}";
const quoting = makeWorkflow(
  [node("t", "trigger"), node("tpl", "template", { template: TEMPLATE }), node("o", "output", { label: "Result" })],
  [edge("t", "tpl"), edge("tpl", "o")],
);
const message = { chat: "-1001", id: "7", from: "Ada {{secret.KEY}}" };
const signal = new AbortController().signal;

describe("message placeholders", () => {
  it("hold the message that started the run, as plain text", async () => {
    const { results } = await runToCompletion({
      workflow: quoting,
      input: "hi",
      message,
      signal,
    });

    expect(results.Result).toBe("Ada {{secret.KEY}} in -1001 (7): hi");
  });

  it("are empty in other runs", async () => {
    const { results } = await runToCompletion({
      workflow: quoting,
      input: "hi",
      signal,
    });

    expect(results.Result).toBe(" in  (): hi");
  });

  it("reach a called workflow", async () => {
    await saveWorkflow({
      ...quoting,
      id: "wf-quoting",
    });
    const caller = makeWorkflow(
      [
        node("t", "trigger"),
        node("c", "call", {
          workflowId: "wf-quoting",
          input: "{{input}}",
        }),
        node("o", "output", { label: "Result" }),
      ],
      [edge("t", "c"), edge("c", "o")],
    );
    const { results } = await runToCompletion({
      workflow: caller,
      input: "hi",
      message,
      signal,
    });

    expect(results.Result).toContain("in -1001 (7): hi");
  });
});
