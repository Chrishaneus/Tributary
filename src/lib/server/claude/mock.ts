import type { ClaudeResult } from "#lib/server/claude/client.ts";
import type { ClaudeConfig } from "#lib/common/types.ts";

/** Builds a placeholder value that matches a JSON Schema: the first enum value, empty text, 0, and so on. */
function sampleFor(schema: unknown): unknown {
  if (typeof schema !== "object" || schema === null) {
    return null;
  }

  const shape = schema as Record<string, unknown>;
  if (Array.isArray(shape.enum)) {
    return shape.enum[0];
  }

  switch (shape.type) {
    case "object":
      return Object.fromEntries(
        Object.entries((shape.properties as Record<string, unknown>) ?? {}).map(([key, value]) => [
          key,
          sampleFor(value),
        ]),
      );
    case "array":
      return [];
    case "string":
      return "mock";
    case "number":
    case "integer":
      return 0;
    case "boolean":
      return false;
    default:
      return null;
  }
}

/** Fake Claude for demos and tests: streams a short reply that quotes the prompt, or sample JSON. */
export async function runMock({
  config,
  prompt,
  schema,
  onText,
  onThinking,
  signal,
}: {
  config: ClaudeConfig;
  prompt: string;
  schema?: Record<string, unknown>;
  onText: (delta: string) => void;
  onThinking: (delta: string) => void;
  signal: AbortSignal;
}): Promise<ClaudeResult> {
  if (config.showThinking) {
    onThinking("Mock thinking: reading the prompt and planning a short reply.");
  }

  const text = schema ? JSON.stringify(sampleFor(schema)) : `[mock ${config.model}] ${prompt.slice(0, 200)}`;
  for (const word of text.split(/(?<= )/)) {
    if (signal.aborted) {
      throw new Error("Run cancelled.");
    }

    onText(word);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  return { text, meta: { model: config.model, mock: true, outputTokens: text.split(" ").length } };
}
