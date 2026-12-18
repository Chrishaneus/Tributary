import Anthropic from "@anthropic-ai/sdk";

export const CREDENTIALS_HINT =
  "To connect Claude: sign in to Claude Code on this machine (run `claude`, then /login), run `ant auth login`, or set ANTHROPIC_API_KEY in .env and restart the server.";

/** One entry per model that declined and handed the request to a fallback model. */
export function fallbacksIn(content: Anthropic.Beta.BetaContentBlock[]): { from: string; to: string }[] {
  return content
    .filter((block) => block.type === "fallback")
    .map((block) => ({ from: block.from.model, to: block.to.model }));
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
