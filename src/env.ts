import { defineEnvVars } from "@sveltejs/kit/env";
import { DEFAULT_MODEL } from "#lib/common/constants";

/** Server-only settings, read from the environment or .env. */
export const variables = defineEnvVars({
  ANTHROPIC_API_KEY: {
    description:
      "Claude API key. Optional: if empty, the SDK uses ANTHROPIC_AUTH_TOKEN or an `ant auth login` profile, and without those Claude nodes use the Claude Code login on this machine.",
    schema: (value) => value || undefined,
  },
  CLAUDE_SIGN_IN: {
    description:
      "How Claude nodes sign in: auto (default) uses the Claude API when it has credentials and otherwise the Claude Code login on this machine; api or claude-login picks one.",
    schema: (value) => {
      const mode = (value || "auto").trim().toLowerCase();
      if (
        mode !== "auto" &&
        mode !== "api" &&
        mode !== "claude-login"
      ) {
        throw new Error("CLAUDE_SIGN_IN must be auto, api or claude-login.");
      }

      return mode as "auto" | "api" | "claude-login";
    },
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
  NO_SCHEDULES: {
    description:
      "Set to 1 to not run schedules or listen for messages in this process, for example when it serves MCP over stdio next to the open app.",
    schema: (value) => value === "1" || value === "true",
  },
  MCP_TOKEN: {
    description:
      "Token MCP clients send (Authorization: Bearer …) to run workflows through /mcp. Empty turns /mcp off.",
    schema: (value) => value || undefined,
  },
  HTTP_BLOCK_PRIVATE: {
    description:
      "Set to 1 to stop HTTP nodes from calling loopback and private-network addresses. Turn this on when others can reach the app.",
    schema: (value) => value === "1" || value === "true",
  },
  HTTP_ALLOWED_HOSTS: {
    description: "Comma-separated hosts HTTP nodes may call (subdomains included). Empty allows any host.",
    schema: (value) =>
      (value ?? "")
        .split(",")
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
  },
  CHROMIUM_PATH: {
    description:
      "Chromium executable for Browser nodes. Empty uses the one from `npx playwright-core install chromium`.",
    schema: (value) => value || undefined,
  },
  DEFAULT_CLAUDE_MODEL: {
    description: "Model used by new Claude nodes.",
    schema: (value) => value || DEFAULT_MODEL,
  },
});
