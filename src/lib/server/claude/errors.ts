import Anthropic from "@anthropic-ai/sdk";
import { ProviderError } from "#lib/server/providers/chat.ts";

export const CREDENTIALS_HINT =
  "To connect Claude: sign in to Claude Code on this machine (run `claude`, then /login), run `ant auth login`, or set ANTHROPIC_API_KEY in .env and restart the server.";

/** One entry per model that declined and handed the request to a fallback model. */
export function fallbacksIn(content: Anthropic.Beta.BetaContentBlock[]): {
  from: string;
  to: string;
}[] {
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

/** How the API words a request for a model it doesn't have, in a 400 answer. */
const API_MODEL_PROBLEM = /^model:|\bmodel\b.*\b(not (found|available|supported)|no longer|retired|deprecated)/i;

/** The same from Claude Code, which reports it as text, and also when the model is overloaded. */
const LOGIN_MODEL_PROBLEM = /overloaded|\bmodel\b.*\b(not found|not available|unavailable|retired)/i;

/**
 * Whether an error means the model itself can't answer right now or any more: overloaded, not found,
 * retired or not offered. Those are worth trying on another model; other errors (a bad prompt, a
 * missing key, a rate limit) would fail there too.
 */
export function isModelUnavailable(err: unknown): boolean {
  // Other model makers' providers: an unknown model, or one that's overloaded.
  if (err instanceof ProviderError) return err.status === 404 || err.status === 503 || err.status === 529;

  if (err instanceof Anthropic.APIError) {
    if (err.status === 529 || err.status === 503 || err.status === 404) return true;
    if (err.status === 400) {
      return API_MODEL_PROBLEM.test(err.message);
    }
    return false;
  }

  // The Claude Code login path reports these as plain errors.
  return err instanceof Error && LOGIN_MODEL_PROBLEM.test(err.message);
}
