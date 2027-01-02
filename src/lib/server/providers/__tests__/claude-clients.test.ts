import { AnthropicBedrock, AnthropicBedrockMantle } from "@anthropic-ai/bedrock-sdk";
import AnthropicFoundry from "@anthropic-ai/foundry-sdk";
import { AnthropicVertex } from "@anthropic-ai/vertex-sdk";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from "vitest";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

vi.mock("$app/env/private", () => env);

const { anthropicModelId, claudeClient, platformModelId, refusalFallbackModel, webToolsFor } =
  await import("#lib/server/providers/claude-clients.ts");

const signal = AbortSignal.timeout(5000);
const policy = () => ({ blockPrivate: false, allowedHosts: [] });

beforeAll(() => {
  process.env.SECRET_TEST_FOUNDRY_KEY = "foundry-key";
  process.env.SECRET_TEST_BEDROCK_KEY = "bedrock-key";
});
afterAll(() => {
  delete process.env.SECRET_TEST_FOUNDRY_KEY;
  delete process.env.SECRET_TEST_BEDROCK_KEY;
});

describe("Claude on the clouds", () => {
  it("works out each cloud's model id, and back", () => {
    expect(platformModelId("bedrock", "claude-opus-5-5")).toBe("anthropic.claude-opus-5-5");

    // Bedrock serves these on bedrock-runtime only, with a global. prefix.
    expect(platformModelId("bedrock", "claude-opus-5-6")).toBe("global.anthropic.claude-opus-5-6");
    expect(platformModelId("bedrock", "us.anthropic.claude-sonnet-5-5")).toBe("us.anthropic.claude-sonnet-5-5");
    expect(platformModelId("vertex", "claude-opus-5-6")).toBe("claude-opus-5-6");
    expect(platformModelId("foundry", "my-deployment")).toBe("my-deployment");
    expect(anthropicModelId("global.anthropic.claude-opus-5-6")).toBe("claude-opus-5-6");
    expect(anthropicModelId("anthropic.claude-haiku-5-5")).toBe("claude-haiku-5-5");
  });

  it("offers the web tools each platform has", () => {
    expect(webToolsFor("anthropic", true, true).map((tool) => tool.type)).toEqual([
      "web_search_20260318",
      "web_fetch_20260318",
    ]);
    expect(webToolsFor("vertex", true, false).map((tool) => tool.type)).toEqual(["web_search_20250305"]);
    expect(webToolsFor("foundry", true, true).map((tool) => tool.type)).toEqual([
      "web_search_20250305",
      "web_fetch_20250910",
    ]);
    expect(() => webToolsFor("vertex", false, true)).toThrow("Web fetch isn't available on this provider");
    expect(() => webToolsFor("bedrock", true, false)).toThrow("Web search isn't available on this provider");
  });

  it("uses each cloud's own SDK client", async () => {
    const bedrock = {
      id: "aws",
      kind: "bedrock" as const,
      label: "",
      region: "us-east-1",
      apiKeySecret: "TEST_BEDROCK_KEY",
    };

    expect(
      await claudeClient({
        provider: bedrock,
        model: "claude-opus-5-5",
        signal,
        policy,
      }),
    ).toBeInstanceOf(AnthropicBedrockMantle);
    expect(
      await claudeClient({
        provider: bedrock,
        model: "claude-opus-5-6",
        signal,
        policy,
      }),
    ).toBeInstanceOf(AnthropicBedrock);

    const vertex = { id: "gcp", kind: "vertex" as const, label: "", region: "global", projectId: "acme" };

    expect(
      await claudeClient({
        provider: vertex,
        model: "claude-opus-5-6",
        signal,
        policy,
      }),
    ).toBeInstanceOf(AnthropicVertex);

    const foundry = {
      id: "az",
      kind: "foundry" as const,
      label: "",
      resource: "acme",
      apiKeySecret: "TEST_FOUNDRY_KEY",
    };

    expect(
      await claudeClient({
        provider: foundry,
        model: "claude-opus-5-5",
        signal,
        policy,
      }),
    ).toBeInstanceOf(AnthropicFoundry);
    await expect(
      claudeClient({
        provider: { ...foundry, apiKeySecret: "MISSING" },
        model: "m",
        signal,
        policy,
      }),
    ).rejects.toThrow("The secret MISSING isn't set");
  });
});

describe("the refusal fallback on the clouds", () => {
  const bedrock = { id: "aws", kind: "bedrock" as const, label: "", region: "us-east-1" };
  const vertex = { id: "gcp", kind: "vertex" as const, label: "", region: "global", projectId: "acme" };
  const foundry = { id: "az", kind: "foundry" as const, label: "", resource: "acme" };

  it("is Claude Opus 4.8 unless the provider chooses another, in the ids of the request's endpoint", () => {
    expect(refusalFallbackModel(bedrock, "claude-opus-5-5")).toBe("anthropic.claude-opus-4-8");

    // bedrock-runtime models fall back on bedrock-runtime.
    expect(refusalFallbackModel(bedrock, "claude-opus-5-6")).toBe("global.anthropic.claude-opus-4-8");
    expect(
      refusalFallbackModel(
        {
          ...bedrock,
          refusalFallback: "claude-sonnet-5-5",
        },
        "claude-opus-5-5",
      ),
    ).toBe("anthropic.claude-sonnet-5-5");
    expect(
      refusalFallbackModel(
        {
          ...bedrock,
          refusalFallback: "us.anthropic.claude-opus-4-7",
        },
        "claude-opus-5-6",
      ),
    ).toBe("us.anthropic.claude-opus-4-7");
    expect(refusalFallbackModel(vertex, "claude-opus-5-6")).toBe("claude-opus-4-8");
    expect(
      refusalFallbackModel(
        {
          ...foundry,
          refusalFallback: "my-opus-deployment",
        },
        "claude-opus-5-5",
      ),
    ).toBe("my-opus-deployment");
  });

  it("is none when turned off, when it's the request's own model, and off the clouds", () => {
    expect(
      refusalFallbackModel(
        {
          ...vertex,
          refusalFallback: "off",
        },
        "claude-opus-5-6",
      ),
    ).toBeNull();
    expect(refusalFallbackModel(vertex, "claude-opus-4-8")).toBeNull();
    expect(refusalFallbackModel(bedrock, "claude-opus-4-8")).toBeNull();
    expect(
      refusalFallbackModel(
        {
          id: "anthropic",
          kind: "anthropic",
          label: "",
        },
        "claude-opus-5-5",
      ),
    ).toBeNull();
  });
});
