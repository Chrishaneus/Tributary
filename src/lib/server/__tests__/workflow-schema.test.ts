import { PRESETS } from "#lib/server/presets";
import { parseWorkflow, SchemaError } from "#lib/server/workflow-schema.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const base = () => ({
  name: "W",
  nodes: [{ id: "c", data: { kind: "claude", label: "C", config: { prompt: "hi" } } }],
  edges: [],
});

describe("parseWorkflow", () => {
  it("fills in missing settings from the defaults and drops unknown fields", () => {
    const workflow = parseWorkflow({
      ...base(),
      extra: 1,
    });

    expect(workflow.nodes[0].data.config).toMatchObject({
      prompt: "hi",
      effort: "medium",
      maxTokens: 16000,
    });
    expect(workflow.nodes[0].position).toEqual({
      x: 0,
      y: 0,
    });
    expect(workflow).not.toHaveProperty("extra");
    expect(workflow.description).toBe("");
  });

  it("keeps a default model, and drops an empty one", () => {
    expect(
      parseWorkflow({
        ...base(),
        defaultModel: " claude-sonnet-5-5 ",
      }).defaultModel,
    ).toBe("claude-sonnet-5-5");
    expect(
      parseWorkflow({
        ...base(),
        defaultModel: "",
      }),
    ).not.toHaveProperty("defaultModel");
    expect(() =>
      parseWorkflow({
        ...base(),
        defaultModel: 5,
      }),
    ).toThrow("defaultModel must be text.");
  });

  it("accepts every preset unchanged", () => {
    for (const preset of PRESETS) {
      const { category: _category, ...workflow } = preset;
      const parsed = parseWorkflow(workflow);

      expect(parsed.nodes).toEqual(workflow.nodes);
      expect(parsed.edges).toEqual(workflow.edges.map((edge) => ({ ...edge, targetHandle: null })));
    }
  });

  it.each([
    ["not an object", "nope", /must be an object/],
    ["missing nodes", { name: "W", edges: [] }, /nodes must be a list/],
    [
      "unknown node kind",
      { ...base(), nodes: [{ id: "x", data: { kind: "shell", config: {} } }] },
      /kind must be one of/,
    ],
    ["bad node id", { ...base(), nodes: [{ id: "a b", data: { kind: "output", config: {} } }] }, /may only contain/],
    [
      "wrong setting type",
      { ...base(), nodes: [{ id: "c", data: { kind: "claude", config: { maxTokens: "9" } } }] },
      /maxTokens must be a number/,
    ],
    [
      "value not allowed",
      { ...base(), nodes: [{ id: "c", data: { kind: "claude", config: { effort: "huge" } } }] },
      /effort must be one of/,
    ],
    ["bad edge", { ...base(), edges: [{ id: "e", source: 1, target: "c" }] }, /edges\[0\]\.source must be text/],
    ["blank name", { ...base(), name: "  " }, /name must not be empty/],
  ])("rejects %s", (_label, body, message) => {
    expect(() => parseWorkflow(body)).toThrow(SchemaError);
    expect(() => parseWorkflow(body)).toThrow(message);
  });
});

describe("list settings", () => {
  const switchNode = (cases: unknown) => ({
    name: "W",
    nodes: [{ id: "s", data: { kind: "switch", config: { cases } } }],
    edges: [],
  });

  it("accepts a list of text", () => {
    expect(parseWorkflow(switchNode(["a", "b"])).nodes[0].data.config).toMatchObject({ cases: ["a", "b"] });
  });

  it("rejects anything else", () => {
    expect(() => parseWorkflow(switchNode("a"))).toThrow(/cases must be a list of text/);
    expect(() => parseWorkflow(switchNode([1]))).toThrow(/cases must be a list of text/);
  });
});

describe.each(["errorBranch", "goOnAfterFailure"] as const)("%s", (flag) => {
  const withFlag = (value: unknown) => ({
    ...base(),
    nodes: [{ id: "c", data: { kind: "claude", label: "C", config: {}, [flag]: value } }],
  });

  it("keeps it when on and leaves it out when off", () => {
    expect(parseWorkflow(withFlag(true)).nodes[0].data[flag]).toBe(true);
    expect(parseWorkflow(withFlag(false)).nodes[0].data).not.toHaveProperty(flag);
  });

  it("rejects a value that isn't true or false", () => {
    expect(() => parseWorkflow(withFlag("yes"))).toThrow(SchemaError);
  });
});
