import {
  describe,
  expect,
  it,
} from "vitest";
import { nearestEffort, offersEffort } from "#lib/common/models/model-options.ts";
import { featuresOf } from "#lib/common/providers/catalog.ts";
import { chatModelFacts, isOpenAIItself } from "#lib/common/providers/chat-models.ts";
import type { ProviderSummary } from "#lib/common/providers/types.ts";

const openai = { kind: "openai" as const, baseUrl: "https://api.openai.com/v1" };
const gemini = { kind: "gemini" as const };

describe("other model makers' models", () => {
  it("knows OpenAI's and Gemini's models, and their fixed versions", () => {
    expect(chatModelFacts(openai, "gpt-5.5-2026-04-23")).toBe(chatModelFacts(openai, "gpt-5.5"));
    expect(chatModelFacts(openai, "gpt-5.5-pro")).not.toBe(chatModelFacts(openai, "gpt-5.5"));
    expect(chatModelFacts(gemini, "models/gemini-3.8-flash-001")).toBe(chatModelFacts(gemini, "gemini-3.8-flash"));
    expect(chatModelFacts(openai, "gpt-99")).toBeUndefined();
  });

  it("knows nothing of models on servers that only offer the same API", () => {
    const proxy = { kind: "openai" as const, baseUrl: "https://api.openai.com.example.com/v1" };

    expect(isOpenAIItself(openai)).toBe(true);
    expect(isOpenAIItself(proxy)).toBe(false);
    expect(chatModelFacts(proxy, "gpt-5.5")).toBeUndefined();
    expect(featuresOf(proxy)).toMatchObject({
      effort: false,
      thinking: false,
    });
    expect(featuresOf(openai)).toMatchObject({
      effort: true,
      thinking: true,
    });
  });

  it("finds the nearest effort a model takes: the next lower, else its lowest", () => {
    expect(nearestEffort(["low", "high"], "medium")).toBe("low");
    expect(nearestEffort(["low", "medium", "high"], "max")).toBe("high");
    expect(nearestEffort(["medium", "high"], "low")).toBe("medium");
    expect(nearestEffort([], "low")).toBeUndefined();
  });

  it("hides the effort of a model that takes none, except on Claude, where it's an error to fix", () => {
    const provider = (claude: boolean) => ({ claude, features: { effort: true } }) as ProviderSummary;
    const info = { id: "m", label: "m", efforts: [] };

    expect(offersEffort(info, provider(false))).toBe(false);
    expect(offersEffort(info, provider(true))).toBe(true);
    expect(offersEffort(undefined, provider(false))).toBe(true);
  });
});
