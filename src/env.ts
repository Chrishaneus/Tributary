import { defineEnvVars } from "@sveltejs/kit/env";
import { DEFAULT_MODEL } from "#lib/defaults.ts";

/** Server-only settings, read from the environment or .env. */
export const variables = defineEnvVars({
  ANTHROPIC_API_KEY: {
    description:
      "Claude API key. Optional: if empty, the SDK uses ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile.",
    schema: (value) => value || undefined,
  },
  MOCK_CLAUDE: {
    description:
      "Set to 1 to replace Claude calls with fake streamed text: no credentials needed, nothing billed. For demos and tests.",
    schema: (value) => value === "1" || value === "true",
  },
  APP_PASSWORD: {
    description: "When set, the app asks for this password before showing anything. Webhooks keep using their tokens.",
    schema: (value) => value || undefined,
  },
  DEFAULT_CLAUDE_MODEL: {
    description: "Model used by new Claude nodes.",
    schema: (value) => value || DEFAULT_MODEL,
  },
});
