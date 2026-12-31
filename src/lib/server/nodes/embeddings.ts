// Embeddings: finds the items of a list most like a query, by the cosine similarity of their embeddings
// from an OpenAI-compatible or Gemini provider.
import type { TextResult } from "#lib/server/engine/types.ts";
import { createHash } from "node:crypto";
import { MOCK_CLAUDE } from "$app/env/private";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import type { EmbeddingsConfig } from "#lib/common/types.ts";
import type { ProviderConfig } from "#lib/common/providers/types.ts";

/** The model used when the node doesn't name one. */
export const DEFAULT_EMBEDDING_MODELS: Partial<Record<ProviderConfig["kind"], string>> = {
  openai: "text-embedding-3-small",
  gemini: "gemini-embedding-001",
};

/** At most this many items are embedded in one run. */
export const MAX_EMBED_ITEMS = 2000;

/** The items of a JSON list, or the non-empty lines of plain text. */
export function parseItems(text: string): unknown[] {
  const trimmed = text.trim();
  if (trimmed.startsWith("[")) {
    try {
      const list = JSON.parse(trimmed);
      if (Array.isArray(list)) {
        return list;
      }
    } catch {
      // Not a JSON list: read it as lines.
    }
  }

  return trimmed
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

/** The text of an item to embed: a string as it is, a field of an object, or the whole item as JSON. */
function itemText(
  item: unknown,
  field: string,
): string {
  if (typeof item === "string") {
    return item;
  }

  if (
    field &&
    item &&
    typeof item === "object"
  ) {
    const value = (item as Record<string, unknown>)[field];
    return typeof value === "string" ? value : JSON.stringify(value ?? "");
  }

  return JSON.stringify(item);
}

export function cosine(
  first: number[],
  second: number[],
): number {
  let dot = 0;
  let firstSquares = 0;
  let secondSquares = 0;
  for (let i = 0; i < Math.min(first.length, second.length); i++) {
    dot += first[i] * second[i];
    firstSquares += first[i] * first[i];
    secondSquares += second[i] * second[i];
  }

  return firstSquares && secondSquares ? dot / Math.sqrt(firstSquares * secondSquares) : 0;
}

/** Mock mode's embeddings: words hashed into a small vector, so texts sharing words come out alike. */
function mockVector(text: string): number[] {
  const vector = new Array(64).fill(0);
  for (const word of text.toLowerCase().match(/\w+/g) ?? []) {
    vector[createHash("sha256").update(word).digest()[0] % 64] += 1;
  }

  return vector;
}

async function embed({
  provider,
  model,
  texts,
  kind,
  signal,
}: {
  provider: ProviderConfig;
  model: string;
  texts: string[];
  kind: "query" | "document";
  signal: AbortSignal;
}): Promise<{
  vectors: number[][];
  tokens: number;
}> {
  if (provider.kind === "openai") {
    const { embedOpenAI } = await import("#lib/server/providers/openai.ts");
    return embedOpenAI({
      provider,
      model,
      texts,
      signal,
    });
  }

  const { embedGemini } = await import("#lib/server/providers/gemini.ts");

  return embedGemini({
    provider,
    model,
    texts,
    taskType: kind === "query" ? "RETRIEVAL_QUERY" : "RETRIEVAL_DOCUMENT",
    signal,
  });
}

/** Ranks the items by how alike they are to the query; outputs the top ones with their scores. */
export async function runEmbeddings(
  config: EmbeddingsConfig,
  filled: {
    query: string;
    items: string;
  },
  signal: AbortSignal,
): Promise<TextResult> {
  const provider = await resolveProvider(config.provider);
  if (provider.kind !== "openai" && provider.kind !== "gemini") {
    throw new Error(
      `${provider.label || provider.id} doesn't make embeddings. Choose an OpenAI-compatible or Gemini provider (Settings › Providers).`,
    );
  }

  const query = filled.query.trim();
  if (!query) {
    throw new Error("The query is empty.");
  }

  const items = parseItems(filled.items);
  if (!items.length) {
    throw new Error("There are no items to compare: give a JSON list, or one item per line.");
  }

  if (items.length > MAX_EMBED_ITEMS) {
    throw new Error(`At most ${MAX_EMBED_ITEMS} items can be compared at once; this list has ${items.length}.`);
  }

  const model = config.model.trim() || DEFAULT_EMBEDDING_MODELS[provider.kind]!;
  const texts = items.map((item) => itemText(item, config.field.trim()));

  let queryVector: number[];
  let vectors: number[][];
  let tokens = 0;
  if (MOCK_CLAUDE) {
    queryVector = mockVector(query);
    vectors = texts.map(mockVector);
  } else {
    const queryResult = await embed({
      provider,
      model,
      texts: [query],
      kind: "query",
      signal,
    });
    const documentResult = await embed({
      provider,
      model,
      texts,
      kind: "document",
      signal,
    });

    [queryVector] = queryResult.vectors;
    vectors = documentResult.vectors;
    tokens = queryResult.tokens + documentResult.tokens;

    if (!queryVector || vectors.length !== texts.length) {
      throw new Error(
        `${provider.label || provider.id} returned ${vectors.length} embeddings for ${texts.length} items.`,
      );
    }
  }

  const ranked = items
    .map((item, i) => ({ score: Math.round(cosine(queryVector, vectors[i]) * 10_000) / 10_000, item }))
    .sort((first, second) => second.score - first.score)
    .slice(0, config.topK);

  return {
    text: JSON.stringify(ranked, null, 2),
    meta: {
      model,
      provider: provider.id,
      providerKind: provider.kind,
      items: items.length,
      ...(tokens ? { embeddingTokens: tokens } : {}),
      ...(MOCK_CLAUDE ? { mock: true } : {}),
    },
  };
}
