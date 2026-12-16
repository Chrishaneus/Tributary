import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { fallbacksIn } from "#lib/server/claude/client.ts";

describe("fallbacksIn", () => {
  it("lists each model hand-over in the reply", () => {
    const content = [
      { type: "text", text: "partial" },
      {
        type: "fallback",
        from: { model: "claude-opus-5-5" },
        to: { model: "claude-opus-4-8" },
        trigger: { type: "refusal" },
      },
      { type: "text", text: "rest" },
    ] as unknown as Anthropic.Beta.BetaContentBlock[];
    expect(fallbacksIn(content)).toEqual([{ from: "claude-opus-5-5", to: "claude-opus-4-8" }]);
  });

  it("returns nothing when no fallback happened", () => {
    expect(fallbacksIn([{ type: "text", text: "hi" }] as unknown as Anthropic.Beta.BetaContentBlock[])).toEqual([]);
  });
});
