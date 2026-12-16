import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_API_KEY, MOCK_CLAUDE } from "$app/env/private";
import type { ClaudeConfig } from "#lib/types.ts";

let client: Anthropic | undefined;

/**
 * Creates the client on first use. A key in .env (read by SvelteKit) wins; otherwise the SDK
 * resolves credentials itself: ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile.
 */
function getClient(): Anthropic {
  client ??= new Anthropic(ANTHROPIC_API_KEY ? { apiKey: ANTHROPIC_API_KEY } : {});
  return client;
}

// Models that accept the server-side refusal fallback (`fallbacks: "default"`).
const FALLBACK_MODELS = new Set([
  "claude-fable-5-2",
  "claude-fable-5-1",
  "claude-opus-5-5",
  "claude-opus-5",
  "claude-sonnet-5-5",
]);

const CREDENTIALS_HINT =
  "To connect Claude: run `ant auth login`, or set ANTHROPIC_API_KEY in .env, then restart the server.";

export interface ClaudeResult {
  text: string;
  meta: Record<string, unknown>;
}

/**
 * Runs one Claude step. Streams text through `onText` and returns the final text.
 * Adaptive thinking is on; how much the model thinks is set by `effort`.
 */
export async function runClaude(
  config: ClaudeConfig,
  prompt: string,
  system: string,
  onText: (delta: string) => void,
  signal: AbortSignal,
): Promise<ClaudeResult> {
  if (MOCK_CLAUDE) return runMock(config, prompt, onText, signal);

  const useFallback = FALLBACK_MODELS.has(config.model);

  const stream = getClient().beta.messages.stream(
    {
      model: config.model,
      max_tokens: config.maxTokens,
      ...(system.trim() ? { system } : {}),
      messages: [{ role: "user", content: prompt }],
      thinking: { type: "adaptive" },
      output_config: { effort: config.effort },
      ...(useFallback
        ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" as const }
        : {}),
    },
    { signal },
  );

  stream.on("text", onText);
  let message;
  try {
    message = await stream.finalMessage();
  } catch (err) {
    // The SDK raises a plain Error (not an APIError) when it finds no credentials at all.
    if (!(err instanceof Anthropic.APIError) && !signal.aborted) {
      throw new Error(`${(err as Error).message}\n\n${CREDENTIALS_HINT}`);
    }
    throw err;
  }

  if (message.stop_reason === "refusal") {
    const category = message.stop_details?.category ?? "unspecified";
    throw new Error(`Claude declined this request (category: ${category}).`);
  }

  const text = message.content
    .filter((block) => block.type === "text")
    .map((block) => block.text)
    .join("");

  return {
    text,
    meta: {
      model: message.model,
      stopReason: message.stop_reason,
      truncated: message.stop_reason === "max_tokens",
      inputTokens: message.usage.input_tokens,
      outputTokens: message.usage.output_tokens,
    },
  };
}

/** Fake Claude for demos and tests: streams a short reply that quotes the prompt. */
async function runMock(
  config: ClaudeConfig,
  prompt: string,
  onText: (delta: string) => void,
  signal: AbortSignal,
): Promise<ClaudeResult> {
  const text = `[mock ${config.model}] ${prompt.slice(0, 200)}`;
  for (const word of text.split(/(?<= )/)) {
    if (signal.aborted) throw new Error("Run cancelled.");
    onText(word);
    await new Promise((r) => setTimeout(r, 5));
  }
  return { text, meta: { model: config.model, mock: true, outputTokens: text.split(" ").length } };
}

/** Turns SDK errors into short messages for the UI. */
export function describeClaudeError(err: unknown): string {
  if (err instanceof Anthropic.AuthenticationError) {
    return `Claude authentication failed. ${CREDENTIALS_HINT}`;
  }
  if (err instanceof Anthropic.PermissionDeniedError) return `Claude permission denied: ${err.message}`;
  if (err instanceof Anthropic.NotFoundError) return `Claude model or resource not found: ${err.message}`;
  if (err instanceof Anthropic.RateLimitError) return "Claude rate limit reached. Try again shortly.";
  if (err instanceof Anthropic.BadRequestError) return `Claude rejected the request: ${err.message}`;
  if (err instanceof Anthropic.APIError) return `Claude API error ${err.status ?? ""}: ${err.message}`;
  if (err instanceof Error) return err.message;
  return String(err);
}
