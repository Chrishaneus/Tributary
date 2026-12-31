import { OTHER_CATEGORY } from "#lib/common/constants/branches.ts";
import type { ClassifyConfig } from "#lib/common/types.ts";
import { runClaude } from "#lib/server/claude/client.ts";

/** Room for adaptive thinking plus the short JSON answer. */
const MAX_TOKENS = 4000;

const SYSTEM = `You sort text into categories. Read the text, pick the one category that fits it best, and give a one-sentence reason. Pick "${OTHER_CATEGORY}" only when none of the listed categories fits.`;

/** Asks Claude which category `text` belongs to. Returns one of the configured names, or "other". */
export async function classify({
  config,
  text,
  instructions,
  signal,
}: {
  config: ClassifyConfig;
  text: string;
  instructions: string;
  signal: AbortSignal;
}): Promise<{
  category: string;
  reason: string;
  meta: Record<string, unknown>;
}> {
  const categories = config.categories.filter((name) => name.trim());
  if (categories.length === 0) {
    throw new Error("Add at least one category.");
  }

  if (!text.trim()) {
    throw new Error("There is no text to classify.");
  }

  const schema = {
    type: "object",
    properties: {
      reason: { type: "string" },
      category: { type: "string", enum: [...categories, OTHER_CATEGORY] },
    },
    required: ["reason", "category"],
    additionalProperties: false,
  };

  const prompt = [
    "<categories>",
    ...categories.map((name) => `- ${name}`),
    "</categories>",
    "",
    "<text>",
    text,
    "</text>",
  ].join("\n");

  const system = instructions.trim() ? `${SYSTEM}\n\n${instructions.trim()}` : SYSTEM;
  const result = await runClaude({
    config: {
      provider: config.provider,
      model: config.model,
      fallbackModel: "",
      system,
      prompt,
      effort: config.effort,
      maxTokens: MAX_TOKENS,
      outputFormat: "json",
      jsonSchema: JSON.stringify(schema),
      showThinking: false,
      webSearch: false,
      webFetch: false,
      retries: 0,
      timeoutSeconds: 0,
      forEach: false,
    },
    prompt,
    system,
    onText: () => {},
    signal,
  });

  let answer: {
    category?: unknown;
    reason?: unknown;
  };
  try {
    answer = JSON.parse(result.text);
  } catch {
    throw new Error("Claude's answer was cut off before it named a category. Try a lower effort.");
  }

  const category = categories.includes(answer.category as string) ? (answer.category as string) : OTHER_CATEGORY;

  return { category, reason: typeof answer.reason === "string" ? answer.reason : "", meta: result.meta };
}
