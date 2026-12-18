import { existsSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { defineConfig, devices } from "@playwright/test";

// Runs the real-Claude tests: `npm run test:real-claude`. These call the Claude API and are billed (a few
// cents a run), so they're separate from `npm run test:e2e`, which mocks Claude.
//
// With REAL_CLAUDE_URL set, the tests run against an app already running there, such as the Docker
// container `npm run test:real-claude:docker` starts, instead of building and starting one here.
const PORT = 4175;
const externalUrl = process.env.REAL_CLAUDE_URL;

if (existsSync(".env")) process.loadEnvFile(".env");

/** Whether `ant auth login` has stored a profile: its folder exists and isn't empty. */
function hasProfile(): boolean {
  const dir = path.join(homedir(), ".config", "anthropic");
  return existsSync(dir) && readdirSync(dir).length > 0;
}

/**
 * Whether the app can reach Claude: a key or token, or an `ant auth login` profile. A profile on this
 * machine doesn't reach a container, so an app at REAL_CLAUDE_URL needs a key or token.
 */
export const hasCredentials = Boolean(
  process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || (!externalUrl && hasProfile()),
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
    hasCredentials && !externalUrl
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
