import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_API_KEY } from "$app/env/private";

let client: Anthropic | undefined;

/**
 * The Claude API client, created on first use. A key in .env (read by SvelteKit) wins; otherwise the SDK
 * resolves credentials itself: ANTHROPIC_API_KEY, ANTHROPIC_AUTH_TOKEN, or an `ant auth login` profile.
 */
export function getClient(): Anthropic {
  client ??= new Anthropic(ANTHROPIC_API_KEY ? { apiKey: ANTHROPIC_API_KEY } : {});
  return client;
}
