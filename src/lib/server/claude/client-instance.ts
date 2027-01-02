import Anthropic from "@anthropic-ai/sdk";
import { ANTHROPIC_API_KEY } from "$app/env/private";

let client: Anthropic | undefined;
/** The key `client` was made with. */
let clientKey: string | undefined;

/**
 * The Claude API client, made on first use and again when the key changes. A key in .env (read by SvelteKit) wins,
 * then one saved in the app; otherwise the SDK resolves credentials itself: ANTHROPIC_AUTH_TOKEN, or an
 * `ant auth login` profile.
 */
export function getClient(): Anthropic {
  const key = ANTHROPIC_API_KEY || process.env.ANTHROPIC_API_KEY;
  if (!client || key !== clientKey) {
    client = new Anthropic(key ? { apiKey: key } : {});
    clientKey = key;
  }

  return client;
}
