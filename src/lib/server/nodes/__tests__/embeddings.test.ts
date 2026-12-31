import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";
import type { EmbeddingsConfig } from "#lib/common/types.ts";

const env = vi.hoisted(() => ({ MOCK_CLAUDE: false, ANTHROPIC_API_KEY: "test-key", CLAUDE_SIGN_IN: "api" }));

vi.mock("$app/env/private", () => env);

const { cosine, parseItems, runEmbeddings } = await import("#lib/server/nodes/embeddings.ts");
const { fakeNetwork, reply } = await import("#lib/testing/social.ts");
const { temporaryProviders } = await import("#lib/testing/providers.ts");

const net = fakeNetwork();
const save = temporaryProviders();
const signal = () => new AbortController().signal;
const config = (patch: Partial<EmbeddingsConfig>): EmbeddingsConfig => ({
  ...NODE_DEFAULTS.embeddings.config,
  ...patch,
});

/** Vectors by text: the query is closest to "cats", then "dogs". */
const VECTORS: Record<string, number[]> = {
  pets: [1, 1, 0],
  cats: [1, 0.9, 0],
  dogs: [1, 0.2, 0.3],
  taxes: [0, 0, 1],
};

beforeAll(() => {
  process.env.SECRET_TEST_GEMINI_KEY = "gemini-key";
});
beforeEach(async () => {
  env.MOCK_CLAUDE = false;
  await save([
    { id: "local", kind: "openai", baseUrl: "http://localhost:11434/v1", defaultModel: "llama3.3" },
    { id: "gemini", kind: "gemini", apiKeySecret: "TEST_GEMINI_KEY", defaultModel: "gemini-2.5-flash" },
  ]);
});

describe("Embeddings node", () => {
  it("ranks lines by similarity to the query, through an OpenAI-compatible server", async () => {
    net.routes["POST http://localhost:11434/v1/embeddings"] = (call) => {
      const input = (call.json as { input: string[] }).input;
      return reply({
        data: input.map((text, index) => ({ index, embedding: VECTORS[text] })),
        usage: { prompt_tokens: input.length },
      });
    };
    const result = await runEmbeddings(
      config({
        provider: "local",
        topK: 2,
      }),
      {
        query: "pets",
        items: "taxes\ncats\ndogs",
      },
      signal(),
    );

    expect(JSON.parse(result.text).map((match: { item: string }) => match.item)).toEqual(["cats", "dogs"]);
    expect(net.calls[0].json).toEqual({
      model: "text-embedding-3-small",
      input: ["pets"],
    });
    expect(result.meta).toMatchObject({
      model: "text-embedding-3-small",
      items: 3,
      embeddingTokens: 4,
    });
  });

  it("compares a field of JSON objects through Gemini, as a query and documents", async () => {
    net.routes["POST https://generativelanguage.googleapis.com/v1beta/models/gemini-embedding-001:batchEmbedContents"] =
      (call) => {
        const requests = (call.json as { requests: { content: { parts: { text: string }[] } }[] }).requests;
        return reply({ embeddings: requests.map((request) => ({ values: VECTORS[request.content.parts[0].text] })) });
      };
    const items = JSON.stringify([
      { title: "taxes", id: 1 },
      { title: "cats", id: 2 },
    ]);
    const result = await runEmbeddings(
      config({
        provider: "gemini",
        field: "title",
        topK: 1,
      }),
      {
        query: "pets",
        items,
      },
      signal(),
    );

    expect(JSON.parse(result.text)).toEqual([{ score: expect.any(Number), item: { title: "cats", id: 2 } }]);

    const kinds = net.calls.map((call) => (call.json as { requests: { taskType: string }[] }).requests[0].taskType);

    expect(kinds).toEqual(["RETRIEVAL_QUERY", "RETRIEVAL_DOCUMENT"]);
  });

  it("works without a provider call in mock mode", async () => {
    env.MOCK_CLAUDE = true;
    const result = await runEmbeddings(
      config({
        provider: "local",
        topK: 1,
      }),
      {
        query: "red apples",
        items: "blue sky\nred apples today",
      },
      signal(),
    );

    expect(JSON.parse(result.text)[0].item).toBe("red apples today");
    expect(net.calls).toEqual([]);
  });

  it("refuses a provider without embeddings, and empty input", async () => {
    await expect(
      runEmbeddings(
        config({ provider: "anthropic" }),
        {
          query: "q",
          items: "a",
        },
        signal(),
      ),
    ).rejects.toThrow("doesn't make embeddings");
    await expect(
      runEmbeddings(
        config({ provider: "local" }),
        {
          query: " ",
          items: "a",
        },
        signal(),
      ),
    ).rejects.toThrow("The query is empty");
    await expect(
      runEmbeddings(
        config({ provider: "local" }),
        {
          query: "q",
          items: "\n",
        },
        signal(),
      ),
    ).rejects.toThrow("There are no items");
  });

  it("reads JSON lists or lines, and scores direction", () => {
    expect(parseItems('[1, "a"]')).toEqual([1, "a"]);
    expect(parseItems("[not json\n b ")).toEqual(["[not json", "b"]);
    expect(cosine([1, 0], [2, 0])).toBe(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
  });
});
