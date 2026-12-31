// Calls each provider set up in providers.json for real: `REAL_PROVIDERS=1 npm run test:real-providers`.
// Each test sends a request of a few tokens, billed by the provider (or free on a local server). The
// opt-in is read from the command line, not .env, so a line in .env can't switch them on for every run.
import { describe, expect, it, vi } from "vitest";
import { NODE_DEFAULTS } from "#lib/common/constants/node-catalog.ts";

const optedIn = process.env.REAL_PROVIDERS === "1";

vi.mock("$app/env/private", async (original) => ({
  ...(await original<Record<string, unknown>>()),
  MOCK_CLAUDE: false,
}));

const { readProviders } = await import("#lib/server/providers/store.ts");
const { runClaude } = await import("#lib/server/claude/client.ts");
const { runEmbeddings } = await import("#lib/server/nodes/embeddings.ts");
const { generateWorkflow } = await import("#lib/server/generator/generate.ts");

const providers = optedIn ? (await readProviders()).providers : [];
// REAL_PROVIDERS_ONLY=ollama,aws picks some of them.
const only = process.env.REAL_PROVIDERS_ONLY?.split(",").map((id) => id.trim());
const chosen = providers.filter((provider) => !only || only.includes(provider.id));

describe.skipIf(!optedIn || !chosen.length)("real providers", () => {
  it.each(chosen.map((provider) => [provider.id, provider] as const))(
    "%s answers a Claude node",
    async (_id, provider) => {
      const model =
        provider.kind === "openai" || provider.kind === "gemini" ? (provider.defaultModel ?? "") : "claude-haiku-5-5";
      const result = await runClaude({
        config: { ...NODE_DEFAULTS.claude.config, provider: provider.id, model, effort: "low", maxTokens: 1024 },
        prompt: "Reply with the single word PONG.",
        system: "",
        onText: () => {},
        signal: AbortSignal.timeout(120_000),
      });

      expect(result.text).toMatch(/pong/i);
      expect(result.meta.provider).toBe(provider.id);
    },
    130_000,
  );

  it.each(chosen.map((provider) => [provider.id, provider] as const))(
    "%s generates a workflow that passes the checks",
    async (_id, provider) => {
      const model =
        provider.kind === "openai" || provider.kind === "gemini" ? (provider.defaultModel ?? "") : "claude-sonnet-5-6";
      const result = await generateWorkflow(
        {
          description:
            "Read the RSS feed at https://example.com/feed.xml, summarize the three newest items in a few sentences, and output the summary.",
          provider: provider.id,
          model,
          // Answers up front, so a model that would ask still builds something.
          answers: [{ question: "Anything else?", answer: "No, nothing else; build it." }],
        },
        AbortSignal.timeout(300_000),
      );

      expect(result.kind).toBe("workflow");

      if (result.kind === "workflow") {
        expect(result.problems).toEqual([]);
        expect(result.workflow.nodes.map((node) => node.data.kind)).toEqual(
          expect.arrayContaining(["trigger", "rss", "output"]),
        );
      }
    },
    310_000,
  );

  const embedding = chosen.filter((provider) => provider.kind === "openai" || provider.kind === "gemini");

  it.skipIf(!embedding.length).each(embedding.map((provider) => [provider.id, provider] as const))(
    "%s makes embeddings",
    async (_id, provider) => {
      const result = await runEmbeddings(
        {
          ...NODE_DEFAULTS.embeddings.config,
          provider: provider.id,
          topK: 1,
        },
        {
          query: "a small cat",
          items: "tax forms\na kitten\nrailway timetable",
        },
        AbortSignal.timeout(60_000),
      );
      expect(JSON.parse(result.text)[0].item).toBe("a kitten");
    },
    70_000,
  );
});
