import { beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { ClassifyConfig } from "#lib/common/types.ts";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

vi.mock("$app/env/private", () => env);

// A fake SDK client: each stream() call returns the next queued message.
const requests: Record<string, unknown>[] = [];
const replies: Record<string, unknown>[] = [];

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error {}

  class Anthropic {
    static APIError = APIError;
    beta = {
      messages: {
        stream: (params: Record<string, unknown>) => {
          requests.push(structuredClone(params));
          const message = replies.shift();

          return { on: () => {}, finalMessage: async () => message };
        },
      },
    };
  }

  return { default: Anthropic };
});

const { classify } = await import("#lib/server/nodes/classify.ts");

const usage = { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };
const config = (patch: Partial<ClassifyConfig> = {}): ClassifyConfig => ({
  ...NODE_DEFAULTS.classify.config,
  categories: ["billing", "bug"],
  ...patch,
});

const reply = (json: unknown) =>
  replies.push({
    model: "m",
    stop_reason: "end_turn",
    content: [{ type: "text", text: JSON.stringify(json) }],
    usage,
  });
const signal = new AbortController().signal;

beforeEach(() => {
  env.MOCK_CLAUDE = false;
  requests.length = 0;
  replies.length = 0;
});

describe("classify", () => {
  it("limits Claude's answer to the categories plus other, and returns its pick", async () => {
    reply({
      reason: "mentions an invoice",
      category: "billing",
    });
    const result = await classify({
      config: config(),
      text: "Where is my invoice?",
      instructions: "Billing covers payments.",
      signal,
    });

    expect(result).toMatchObject({
      category: "billing",
      reason: "mentions an invoice",
    });
    const format = (requests[0].output_config as { format: { schema: { properties: { category: unknown } } } }).format;

    expect(format.schema.properties.category).toEqual({
      type: "string",
      enum: ["billing", "bug", "other"],
    });

    const messages = requests[0].messages as { content: string }[];

    expect(messages[0].content).toContain("- billing\n- bug");
    expect(messages[0].content).toContain("<text>\nWhere is my invoice?\n</text>");
    expect(JSON.stringify(requests[0].system)).toContain("Billing covers payments.");
  });

  it("returns other when Claude picks it", async () => {
    reply({
      reason: "a greeting",
      category: "other",
    });
    expect(
      (
        await classify({
          config: config(),
          text: "hi",
          instructions: "",
          signal,
        })
      ).category,
    ).toBe("other");
  });

  it("refuses to run without categories or text", async () => {
    await expect(
      classify({
        config: config({ categories: [" "] }),
        text: "x",
        instructions: "",
        signal,
      }),
    ).rejects.toThrow(/category/);
    await expect(
      classify({
        config: config(),
        text: "  ",
        instructions: "",
        signal,
      }),
    ).rejects.toThrow(/no text/);
    expect(requests).toHaveLength(0);
  });

  it("picks the first category in mock mode", async () => {
    env.MOCK_CLAUDE = true;
    const result = await classify({
      config: config(),
      text: "anything",
      instructions: "",
      signal,
    });

    expect(result.category).toBe("billing");
    expect(requests).toHaveLength(0);
  });
});
