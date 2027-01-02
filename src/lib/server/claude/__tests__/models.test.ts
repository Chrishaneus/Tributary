import { toOption } from "#lib/server/claude/models.ts";
import type Anthropic from "@anthropic-ai/sdk";
import {
  describe,
  expect,
  it,
} from "vitest";

const supported = { supported: true };
const unsupported = { supported: false };

function info(patch: Partial<Anthropic.ModelInfo> = {}): Anthropic.ModelInfo {
  return {
    id: "claude-x-1",
    display_name: "Claude X 1",
    type: "model",
    created_at: "2026-01-01T00:00:00Z",
    lifecycle: "active",
    deprecated_at: null,
    retires_at: null,
    line: "sonnet",
    max_input_tokens: 1_000_000,
    max_tokens: 64_000,
    capabilities: {
      effort: { supported: true, low: supported, medium: supported, high: supported, xhigh: null, max: supported },
      thinking: { supported: true, types: { adaptive: supported, between_tools: unsupported } },
      server_tools: { supported: true, web_search: supported, code_execution: supported },
    } as unknown as Anthropic.ModelCapabilities,
    ...patch,
  } as Anthropic.ModelInfo;
}

describe("toOption", () => {
  it("keeps the line, limits and capabilities the node settings use", () => {
    expect(toOption(info())).toEqual({
      id: "claude-x-1",
      label: "Claude X 1",
      line: "sonnet",
      maxTokens: 64_000,
      efforts: ["low", "medium", "high", "max"],
      thinking: true,
      webTools: true,
    });
  });

  it("marks a deprecated model with its retirement date", () => {
    expect(
      toOption(
        info({
          lifecycle: "deprecated",
          retires_at: "2027-03-01T00:00:00Z",
        }),
      ).deprecated,
    ).toEqual({
      retiresAt: "2027-03-01T00:00:00Z",
    });
  });

  it("leaves out what the API doesn't say", () => {
    expect(
      toOption(
        info({
          capabilities: null,
          line: null,
          max_tokens: null,
        }),
      ),
    ).toEqual({
      id: "claude-x-1",
      label: "Claude X 1",
    });
  });
});
