import {
  effortOptions,
  maxTokensFor,
  suggestReplacement,
} from "#lib/common/models/model-options.ts";
import type { ModelList, ModelOption } from "#lib/common/types";
import { validateWorkflow } from "#lib/common/validation/validate-workflow.ts";
import {
  edge,
  node,
  makeWorkflow,
} from "#lib/testing/workflow-builders.ts";
import {
  describe,
  expect,
  it,
} from "vitest";

const MODELS: ModelOption[] = [
  {
    id: "claude-opus-5-5",
    label: "Claude Opus 5.5",
    line: "opus",
    maxTokens: 128_000,
    efforts: ["low", "medium", "high", "xhigh", "max"],
    thinking: true,
    webTools: true,
  },
  {
    id: "claude-sonnet-5-5",
    label: "Claude Sonnet 5.5",
    line: "sonnet",
    maxTokens: 128_000,
    efforts: ["low", "medium", "high", "xhigh", "max"],
    thinking: true,
    webTools: true,
  },
  {
    id: "claude-sonnet-5",
    label: "Claude Sonnet 5",
    line: "sonnet",
    deprecated: { retiresAt: "2027-03-01T00:00:00Z" },
  },
  {
    id: "claude-tiny-1",
    label: "Claude Tiny 1",
    line: "haiku",
    maxTokens: 8_000,
    efforts: [],
    thinking: false,
    webTools: false,
  },
];

const api: ModelList = { models: MODELS, source: "api" };
const options = { models: api, serverDefault: "claude-opus-5-5" };

const messages = (
  workflow: Parameters<typeof validateWorkflow>[0],
  nodeId?: string,
  list = options,
) =>
  validateWorkflow(workflow, list)
    .filter((issue) => issue.nodeId === nodeId && !issue.message.startsWith("None of the branches"))
    .map((issue) => `${issue.severity}: ${issue.message}`);

describe("model checks", () => {
  it("flags a model the account doesn't offer, suggesting one from the same line", () => {
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "claude", { model: "claude-sonnet-4-1" })],
      [edge("t", "c")],
    );
    expect(messages(workflow, "c")).toEqual([
      'warning: The model "claude-sonnet-4-1" isn\'t one of the models this account can use: it may be retired, mistyped or from another account. Try Claude Sonnet 5.5 (claude-sonnet-5-5).',
    ]);
  });

  it("flags a model being retired, with the date", () => {
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "classify", { model: "claude-sonnet-5" })],
      [edge("t", "c")],
    );
    expect(messages(workflow, "c")).toEqual([
      "warning: The model Claude Sonnet 5 is being retired on 2027-03-01. Try Claude Sonnet 5.5 (claude-sonnet-5-5).",
    ]);
  });

  it("checks the workflow's default once, not on every node that follows it", () => {
    const workflow = {
      ...makeWorkflow(
        [node("t", "trigger"), node("a", "claude", { model: "" }), node("b", "agent", { model: "" })],
        [edge("t", "a"), edge("a", "b")],
      ),
      defaultModel: "claude-gone-9",
    };

    expect(messages(workflow)).toEqual([
      'warning: The default model "claude-gone-9" isn\'t one of the models this account can use: it may be retired, mistyped or from another account. Try Claude Opus 5.5 (claude-opus-5-5).',
    ]);
    expect(messages(workflow, "a")).toEqual([]);
  });

  it("doesn't call a model unknown when only the built-in list is known", () => {
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "claude", { model: "claude-opus-4-8" })],
      [edge("t", "c")],
    );
    expect(
      messages(workflow, "c", {
        ...options,
        models: { models: MODELS, source: "builtin" },
      }),
    ).toEqual([]);
  });

  it("leaves a model from a placeholder to the run", () => {
    const workflow = makeWorkflow(
      [node("t", "trigger"), node("c", "claude", { model: "{{input}}" })],
      [edge("t", "c")],
    );
    expect(messages(workflow, "c")).toEqual([]);
  });

  it("flags settings the model doesn't support, including through the default", () => {
    const workflow = {
      ...makeWorkflow(
        [
          node("t", "trigger"),
          node("c", "claude", {
            model: "",
            maxTokens: 16_000,
            showThinking: true,
            webSearch: true,
          }),
          node("k", "classify", { model: "claude-tiny-1" }),
        ],
        [edge("t", "c"), edge("c", "k")],
      ),
      defaultModel: "claude-tiny-1",
    };

    expect(messages(workflow, "c")).toEqual([
      "error: Claude Tiny 1 doesn't take an effort setting.",
      "error: Claude Tiny 1 answers with at most 8,000 max tokens.",
      "error: Claude Tiny 1 doesn't think, so there's no thinking to show.",
      "error: Claude Tiny 1 can't use the web search and fetch tools.",
    ]);
    expect(messages(workflow, "k")).toEqual(["error: Claude Tiny 1 doesn't take an effort setting."]);
  });

  it("checks the fallback model too", () => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("same", "claude", {
          model: "",
          fallbackModel: "claude-opus-5-5",
        }),
        node("gone", "claude", {
          model: "claude-sonnet-5-5",
          fallbackModel: "claude-gone-2",
        }),
        node("ok", "claude", {
          model: "claude-opus-5-5",
          fallbackModel: "claude-sonnet-5-5",
        }),
      ],
      [edge("t", "same"), edge("t", "gone"), edge("t", "ok")],
    );

    expect(messages(workflow, "same")).toEqual([
      "warning: The fallback model is the same as the model, so it won't help.",
    ]);
    expect(messages(workflow, "gone")).toEqual([
      'warning: The fallback model "claude-gone-2" isn\'t one of the models this account can use: it may be retired, mistyped or from another account. Try Claude Opus 5.5 (claude-opus-5-5).',
    ]);
    expect(messages(workflow, "ok")).toEqual([]);
  });

  it("accepts a supported effort", () => {
    const workflow = makeWorkflow([node("t", "trigger"), node("c", "claude", { effort: "xhigh" })], [edge("t", "c")]);
    expect(messages(workflow, "c")).toEqual([]);
  });
});

describe("suggestReplacement", () => {
  it("prefers the newest of the same line, guessing the line from the id", () => {
    expect(suggestReplacement("claude-opus-4-1", MODELS)?.id).toBe("claude-opus-5-5");
    expect(suggestReplacement("claude-sonnet-5", MODELS)?.id).toBe("claude-sonnet-5-5");
    expect(suggestReplacement("gpt-4", MODELS)?.id).toBe("claude-opus-5-5");
  });
});

describe("effortOptions and maxTokensFor", () => {
  it("offers the model's efforts, keeping an unsupported current one visible", () => {
    const tiny = { ...MODELS[3], efforts: ["low", "medium"] as const } as unknown as ModelOption;

    expect(effortOptions(tiny, "low").map((option) => option.label)).toEqual(["low", "medium"]);
    expect(effortOptions(tiny, "max").map((option) => option.label)).toEqual(["low", "medium", "max (not supported)"]);
    expect(effortOptions(undefined, "high")).toHaveLength(5);
  });

  it("caps max tokens at the model's limit, or 128,000 when it isn't known", () => {
    expect(maxTokensFor(MODELS[3])).toBe(8_000);
    expect(maxTokensFor(undefined)).toBe(128_000);
  });
});

describe("models per provider", () => {
  const providers = {
    resolvedDefault: "anthropic",
    list: [
      {
        id: "anthropic",
        kind: "anthropic" as const,
        label: "Claude API",
        builtin: true,
        claude: true,
        features: { webSearch: true, webFetch: true, effort: true, thinking: true, embeddings: false },
      },
      {
        id: "gcp",
        kind: "vertex" as const,
        label: "Vertex",
        builtin: false,
        claude: true,
        features: { webSearch: true, webFetch: false, effort: true, thinking: true, embeddings: false },
      },
      {
        id: "ollama",
        kind: "openai" as const,
        label: "Ollama",
        builtin: false,
        claude: false,
        defaultModel: "llama3.3",
        features: { webSearch: false, webFetch: false, effort: false, thinking: false, embeddings: true },
      },
      {
        id: "gemini",
        kind: "gemini" as const,
        label: "Gemini",
        builtin: false,
        claude: false,
        features: { webSearch: false, webFetch: false, effort: true, thinking: true, embeddings: true },
      },
    ],
  };

  const ollamaModels: ModelList = {
    models: [
      { id: "llama3.3", label: "llama3.3" },
      { id: "qwen3", label: "qwen3" },
    ],
    source: "api",
  };

  const geminiModels: ModelList = {
    models: [
      { id: "flash", label: "Flash", efforts: ["low", "medium", "high"], thinking: true },
      { id: "plain", label: "Plain", efforts: [], thinking: false },
    ],
    source: "api",
  };

  const messages = (
    workflow: ReturnType<typeof makeWorkflow>,
    id: string,
  ) =>
    validateWorkflow(workflow, {
      models: { models: MODELS, source: "api" },
      serverDefault: "claude-opus-5-5",
      providers,
      modelsFor: (provider) => ({ ollama: ollamaModels, gemini: geminiModels })[provider],
    })
      .filter((issue) => issue.nodeId === id)
      .map((issue) => `${issue.severity}: ${issue.message}`);

  it("checks a node against its provider's models and features", () => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("local", "claude", { provider: "ollama" }),
        node("typo", "claude", {
          provider: "ollama",
          model: "llama9",
        }),
        node("vertex", "claude", {
          provider: "gcp",
          webFetch: true,
        }),
        node("gone", "claude", { provider: "removed" }),
      ],
      ["local", "typo", "vertex", "gone"].map((id) => edge("t", id)),
    );

    expect(messages(workflow, "local")).toEqual([]);
    expect(messages(workflow, "typo")).toEqual([
      'warning: The model "llama9" isn\'t one of the models this account can use: it may be retired, mistyped or from another account. Try llama3.3 (llama3.3).',
    ]);
    expect(messages(workflow, "vertex")).toEqual(["error: Vertex doesn't offer web fetch."]);
    expect(messages(workflow, "gone")).toEqual([
      'error: The provider "removed" isn\'t set up. Add it under Settings › Providers, or choose another.',
    ]);
  });

  it("warns that another maker's model runs with the nearest effort, and ignores the effort when it takes none", () => {
    const workflow = makeWorkflow(
      [
        node("t", "trigger"),
        node("lowered", "claude", {
          provider: "gemini",
          model: "flash",
          effort: "max",
          showThinking: true,
        }),
        node("none", "claude", {
          provider: "gemini",
          model: "plain",
          effort: "max",
        }),
        node("thinks", "claude", {
          provider: "gemini",
          model: "plain",
          showThinking: true,
        }),
      ],
      ["lowered", "none", "thinks"].map((id) => edge("t", id)),
    );

    expect(messages(workflow, "lowered")).toEqual([
      'warning: Flash doesn\'t take the effort "max"; it runs with "high".',
    ]);
    expect(messages(workflow, "none")).toEqual([]);
    expect(messages(workflow, "thinks")).toEqual(["error: Plain doesn't think, so there's no thinking to show."]);
  });
});
