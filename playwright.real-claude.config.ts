import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Runs the real-Claude tests: `REAL_CLAUDE=1 npm run test:real-claude`. These call Claude for real: billed to the API key
// (a few cents a run), or counted against the plan of the Claude Code login on this machine. So they're
// separate from `npm run test:e2e`, which mocks Claude.
//
// With REAL_CLAUDE_URL set, the tests run against an app already running there, such as the Docker
// container `npm run test:real-claude:docker` starts, instead of building and starting one here.
const PORT = 4175;
const externalUrl = process.env.REAL_CLAUDE_URL;

/**
 * The tests call Claude only when asked by name: `REAL_CLAUDE=1 npm run test:real-claude`. It's read
 * before .env is loaded, so a line in .env can't switch them on for every run.
 */
export const optedIn = process.env.REAL_CLAUDE === "1";

if (existsSync(".env")) {
  process.loadEnvFile(".env");
}

/** Whether `ant auth login` has stored a profile: its folder exists and isn't empty. */
function hasProfile(): boolean {
  const folder = path.join(homedir(), ".config", "anthropic");
  return existsSync(folder) && readdirSync(folder).length > 0;
}

/** Whether Claude Code is signed in on this machine (on macOS the login is in the keychain instead). */
function hasClaudeLogin(): boolean {
  const folder = process.env.CLAUDE_CONFIG_DIR || path.join(homedir(), ".claude");
  return Boolean(process.env.CLAUDE_CODE_OAUTH_TOKEN) || existsSync(path.join(folder, ".credentials.json"));
}

/**
 * Whether the app can reach Claude: a key or token, an `ant auth login` profile, or the Claude Code
 * login. Neither sign-in on this machine reaches a container, so an app at REAL_CLAUDE_URL needs a key
 * or token.
 */
export const hasCredentials = Boolean(
  process.env.ANTHROPIC_API_KEY ||
  process.env.ANTHROPIC_AUTH_TOKEN ||
  (!externalUrl && (hasProfile() || hasClaudeLogin() || process.env.CLAUDE_SIGN_IN === "claude-login")),
);

export default defineConfig({
  testDir: "tests/real-claude",
  fullyParallel: false,
  retries: 0,
  timeout: 180_000,
  reporter: "list",
  use: {
    baseURL: externalUrl || `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    // Browsers run without a window (only the --headed flag shows one).
    headless: true,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
        launchOptions: { executablePath: process.env.CHROMIUM_PATH || undefined },
      },
    },
  ],
  webServer:
    optedIn && hasCredentials && !externalUrl
      ? {
          command: "npm run build && node scripts/start.js",
          url: `http://localhost:${PORT}`,
          reuseExistingServer: false,
          timeout: 120_000,
          env: {
            PORT: String(PORT),
            MOCK_CLAUDE: "",
            APP_PASSWORD: "",
            WORKFLOWS_DIR: "test-results/real-claude/workflows",
            RUNS_DIR: "test-results/real-claude/runs",
          },
        }
      : undefined,
});
