// Asking the generator's model.
import type { GenerateRequest, ClaudeConfig } from "#lib/common/types";
import type { TextResult } from "#lib/server/engine/types.ts";
import { DEFAULT_CLAUDE_MODEL, MOCK_CLAUDE } from "$app/env/private";
import { runClaude } from "#lib/server/claude/client.ts";
import { resolveProvider } from "#lib/server/providers/resolve.ts";
import { NODE_DEFAULTS } from "#lib/common/constants";
import { isClaudeKind } from "#lib/common/providers";
import { mockReply } from "#lib/server/generator/mock-reply.ts";

/** Asks the model once, passing its text on as it arrives; returns its reply text and usage. */
export async function ask({
  request,
  prompt,
  system,
  signal,
  onText = () => {},
}: {
  request: GenerateRequest;
  prompt: string;
  system: string;
  signal: AbortSignal;
  onText?: (delta: string) => void;
}): Promise<TextResult> {
  if (MOCK_CLAUDE) {
    const text = request.description === "explain" ? prompt : mockReply(request);
    for (let i = 0; i < text.length; i += 80) {
      onText(text.slice(i, i + 80));
    }

    return { text, meta: { mock: true } };
  }

  const provider = await resolveProvider(request.provider ?? "");
  const model =
    request.model?.trim() || (isClaudeKind(provider.kind) ? DEFAULT_CLAUDE_MODEL : (provider.defaultModel ?? ""));
  const config: ClaudeConfig = {
    ...NODE_DEFAULTS.claude.config,
    provider: provider.id,
    model,
    effort: "medium",
    maxTokens: 32_000,
  };

  return runClaude({
    config,
    prompt,
    system,
    onText,
    signal,
  });
}
