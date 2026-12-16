import { describe, expect, it } from "vitest";
import { edge, node, workflow } from "../server/__tests__/helpers";
import { hasErrors, validateWorkflow } from "../validate";

const messages = (wf: ReturnType<typeof workflow>, nodeId?: string) =>
  validateWorkflow(wf)
    .filter((i) => nodeId === undefined || i.nodeId === nodeId)
    .map((i) => `${i.severity}: ${i.message}`);

describe("validateWorkflow", () => {
  it("accepts a well-formed workflow", () => {
    const wf = workflow([node("t", "trigger"), node("c", "claude"), node("o", "output")], [edge("t", "c"), edge("c", "o")]);
    expect(validateWorkflow(wf)).toEqual([]);
  });

  it("reports an empty workflow", () => {
    expect(hasErrors(validateWorkflow(workflow([], [])))).toBe(true);
  });

  it("reports loops", () => {
    const wf = workflow([node("t", "trigger"), node("a", "template"), node("b", "template")], [edge("t", "a"), edge("a", "b"), edge("b", "a")]);
    expect(messages(wf).join()).toMatch(/loop/);
  });

  it("warns about nodes with nothing connected, and errors for outputs and If nodes", () => {
    const wf = workflow([node("t", "trigger"), node("tpl", "template"), node("o", "output"), node("if", "condition", { value: "x" })], []);
    expect(messages(wf, "tpl")).toEqual([expect.stringMatching(/^warning: Nothing is connected/)]);
    expect(messages(wf, "o")).toEqual([expect.stringMatching(/^error: Nothing is connected/)]);
    expect(messages(wf, "if")[0]).toMatch(/^error: Nothing is connected/);
  });

  it("checks {{node.<id>}} references", () => {
    const wf = workflow(
      [node("t", "trigger"), node("a", "template", { template: "{{node.missing}}" }), node("b", "template", { template: "{{node.c}}" }), node("c", "output")],
      [edge("t", "a"), edge("a", "b"), edge("b", "c")],
    );
    expect(messages(wf, "a")).toEqual(["error: {{node.missing}} refers to a node that doesn't exist."]);
    expect(messages(wf, "b")).toEqual(["error: {{node.c}} refers to a node that doesn't run before this one."]);
  });

  it("checks Claude settings", () => {
    const wf = workflow([node("t", "trigger"), node("c", "claude", { prompt: " ", model: "", maxTokens: 0 })], [edge("t", "c")]);
    expect(messages(wf, "c")).toEqual([
      "error: The prompt is empty.",
      "error: Choose a model.",
      "error: Max tokens must be a whole number from 1 to 128,000.",
    ]);
  });

  it("checks HTTP URLs and headers", () => {
    const wf = workflow(
      [
        node("t", "trigger"),
        node("bad", "http", { url: "ftp://x", headers: "[1]" }),
        node("ok", "http", { url: "{{input}}", headers: '{"A": "{{input}}"}' }),
      ],
      [edge("t", "bad"), edge("t", "ok")],
    );
    expect(messages(wf, "bad")).toEqual([
      "error: The URL must start with http:// or https://.",
      'error: Headers must be a JSON object, for example {"Accept": "application/json"}.',
    ]);
    expect(messages(wf, "ok")).toEqual([]);
  });

  it("checks If nodes", () => {
    const wf = workflow([node("t", "trigger"), node("if", "condition", { mode: "regex", value: "(" })], [edge("t", "if")]);
    expect(messages(wf, "if")).toEqual(["error: The regular expression is not valid.", "warning: Neither branch is connected."]);
  });

  it("warns when there is no trigger", () => {
    expect(messages(workflow([node("tpl", "template", { template: "x" })], [])).join()).toMatch(/no trigger/);
  });
});

describe("presets", async () => {
  const { PRESETS } = await import("../server/presets");
  it.each(PRESETS.map((p) => [p.name, p] as const))("%s has no problems", (_name, preset) => {
    expect(validateWorkflow(preset)).toEqual([]);
  });
});
