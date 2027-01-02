import type Anthropic from "@anthropic-ai/sdk";
import {
  describe,
  expect,
  it,
} from "vitest";
import { fallbacksIn, isModelUnavailable } from "#lib/server/claude/errors.ts";
import { apiError } from "#lib/testing/claude-errors.ts";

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

describe("isModelUnavailable", () => {
  it("is true for an overloaded, missing or retired model", () => {
    expect(isModelUnavailable(apiError(529, "overloaded_error", "Overloaded"))).toBe(true);
    expect(isModelUnavailable(apiError(404, "not_found_error", "model: claude-opus-3"))).toBe(true);
    expect(isModelUnavailable(apiError(400, "invalid_request_error", "model: claude-x is not supported"))).toBe(true);
    expect(isModelUnavailable(new Error("The model is overloaded, try later"))).toBe(true);
  });

  it("is false for errors another model would have too", () => {
    expect(isModelUnavailable(apiError(401, "authentication_error", "invalid x-api-key"))).toBe(false);
    expect(isModelUnavailable(apiError(429, "rate_limit_error", "Too many requests"))).toBe(false);
    expect(isModelUnavailable(apiError(400, "invalid_request_error", "max_tokens: must be at least 1"))).toBe(false);
    expect(isModelUnavailable(new Error("The prompt is empty."))).toBe(false);
  });
});
