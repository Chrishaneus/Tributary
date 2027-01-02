import {
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { ModelList } from "#lib/common/types";
import { nodeModel, renderWithFields } from "#lib/server/claude/node-model.ts";
import type { RunContext } from "#lib/server/engine/types.ts";

// The list comes from here instead of the Models API.
const list = vi.hoisted(() => ({ value: { models: [], source: "builtin" } as ModelList }));

vi.mock("#lib/server/claude/models.ts", () => ({ listModels: async () => list.value }));

const context = (
  defaultModel?: string,
  outputs: Record<string, string> = {},
) => ({ outputs: new Map(Object.entries(outputs)), workflow: { id: "w", name: "W", defaultModel } }) as RunContext;

beforeEach(() => {
  list.value = { models: [], source: "builtin" };
});

describe("renderWithFields", () => {
  it("fills fields of a JSON input or output, nested ones too", () => {
    const outputs = new Map([["pick", '{"choice": {"model": "claude-haiku-5-5"}, "n": 2}']]);

    expect(
      renderWithFields({
        template: "{{input.model}}",
        input: '{"model": "claude-sonnet-5-5"}',
        outputs,
      }),
    ).toBe("claude-sonnet-5-5");
    expect(
      renderWithFields({
        template: "{{ node.pick.choice.model }}",
        input: "",
        outputs,
      }),
    ).toBe("claude-haiku-5-5");
    expect(
      renderWithFields({
        template: "{{node.pick.n}}",
        input: "",
        outputs,
      }),
    ).toBe("2");
  });

  it("leaves a missing field or non-JSON text empty, and fills the usual placeholders", () => {
    expect(
      renderWithFields({
        template: "[{{input.model}}]",
        input: "plain text",
        outputs: new Map(),
      }),
    ).toBe("[]");
    expect(
      renderWithFields({
        template: "[{{input.nope}}]",
        input: "{}",
        outputs: new Map(),
      }),
    ).toBe("[]");
    expect(
      renderWithFields({
        template: "{{input}}",
        input: "as is",
        outputs: new Map(),
      }),
    ).toBe("as is");
  });
});

describe("nodeModel", () => {
  it("takes a model from the input, checked against the account's list", async () => {
    list.value = { models: [{ id: "claude-haiku-5-5", label: "Claude Haiku 5.5" }], source: "api" };
    expect(
      await nodeModel({
        model: "{{input.model}}",
        context: context(),
        input: '{"model": "claude-haiku-5-5"}',
      }),
    ).toBe("claude-haiku-5-5");
    await expect(
      nodeModel({
        model: "{{input.model}}",
        context: context(),
        input: '{"model": "claude-opus-1"}',
      }),
    ).rejects.toThrow(
      'The model "claude-opus-1" (from {{input.model}}) isn\'t one this account can use. Use a model id such as claude-haiku-5-5.',
    );
  });

  it("only checks the shape of a model id when the account's list isn't known", async () => {
    expect(
      await nodeModel({
        model: "{{input.model}}",
        context: context(),
        input: '{"model": "claude-opus-4-8"}',
      }),
    ).toBe("claude-opus-4-8");
    await expect(
      nodeModel({
        model: "{{input.model}}",
        context: context(),
        input: '{"model": "gpt-5; rm -rf /"}',
      }),
    ).rejects.toThrow("isn't one this account can use");
  });

  it("falls back to the defaults when the field is empty", async () => {
    expect(
      await nodeModel({
        model: "{{input.model}}",
        context: context("claude-sonnet-5-5"),
        input: "{}",
      }),
    ).toBe("claude-sonnet-5-5");
  });

  it("doesn't look at the list for a model chosen in the settings", async () => {
    list.value = { models: [], source: "api" };
    expect(
      await nodeModel({
        model: "claude-anything",
        context: context(),
      }),
    ).toBe("claude-anything");
    expect(
      await nodeModel({
        model: "",
        context: context("claude-sonnet-5-5"),
      }),
    ).toBe("claude-sonnet-5-5");
  });
});
